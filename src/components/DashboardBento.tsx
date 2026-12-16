import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Bot,
  Check,
  CloudUpload,
  Copy,
  FileEdit,
  FileStack,
  FileText,
  GitMerge,
  HardDrive,
  Images,
  Layers,
  RotateCw,
  Scissors,
  Signature,
  Sparkles,
  Stamp,
  Star,
  Trash2,
  Zap,
} from 'lucide-react';
import type { DocumentRecord, NavRoute, PdfPageItem } from '../types/paperpilot';
import { readUploadedPdfInfo } from '../utils/pdfEngine';

interface DashboardBentoProps {
  documentName: string;
  pages: PdfPageItem[];
  libraryDocs: DocumentRecord[];
  storageMode: 'firebase-cloud' | 'supabase';
  onNavigate: (route: NavRoute) => void;
  onOpenDocumentInStudio: (name: string, size: string) => void;
  onDeleteDocument: (id: string) => void;
  onToggleStar: (id: string) => void;
  onImportPdfPages: (name: string, size: string, importedPages: PdfPageItem[]) => void;
  onSyncCloud: () => void;
  isSyncing: boolean;
}

const FREE_LIMIT_MB = 20;

function parseSizeToMB(sizeStr: string): number {
  const num = parseFloat(sizeStr);
  if (!Number.isFinite(num) || num <= 0) return 0;
  if (sizeStr.toUpperCase().includes('GB')) return num * 1024;
  if (sizeStr.toUpperCase().includes('MB')) return num;
  if (sizeStr.toUpperCase().includes('KB')) return num / 1024;
  return num / (1024 * 1024);
}

export function DashboardBento({
  documentName,
  pages,
  libraryDocs,
  storageMode,
  onNavigate,
  onOpenDocumentInStudio,
  onDeleteDocument,
  onToggleStar,
  onImportPdfPages,
  onSyncCloud,
  isSyncing,
}: DashboardBentoProps) {
  const [isDragging, setIsDragging] = useState(false);
  const [filterTab, setFilterTab] = useState<'all' | 'starred' | 'recent'>('all');
  const [uploadNotice, setUploadNotice] = useState('');
  const [aiMode, setAiMode] = useState<'summarize' | 'extract' | 'action-items' | null>(null);
  const [aiOutput, setAiOutput] = useState('');
  const [isAiLoading, setIsAiLoading] = useState(false);
  const [copiedSummary, setCopiedSummary] = useState(false);

  const storageUsedMB = useMemo(() => {
    const total = libraryDocs.reduce((sum, doc) => sum + parseSizeToMB(doc.size), 0);
    return Math.round(total * 10) / 10;
  }, [libraryDocs]);

  const usagePercent = Math.min(100, Math.round((storageUsedMB / FREE_LIMIT_MB) * 100));

  const filteredDocs = useMemo(() => {
    if (filterTab === 'starred') return libraryDocs.filter((d) => d.isStarred);
    if (filterTab === 'recent') return libraryDocs.slice(0, 4);
    return libraryDocs;
  }, [libraryDocs, filterTab]);

  const handleFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const first = fileList[0];
    const kb = Math.max(1, Math.round(first.size / 1024));
    const sizeLabel = kb >= 1024 ? `${(kb / 1024).toFixed(1)} MB` : `${kb} KB`;

    if (first.name.toLowerCase().endsWith('.pdf') || first.type === 'application/pdf') {
      try {
        const info = await readUploadedPdfInfo(first);
        onImportPdfPages(first.name, sizeLabel, info.pages);
        setUploadNotice(`Loaded ${first.name} (${info.pageCount} page${info.pageCount === 1 ? '' : 's'}).`);
      } catch {
        setUploadNotice(`Added ${first.name} to workspace.`);
        onOpenDocumentInStudio(first.name, sizeLabel);
      }
    } else if (/\.(png|jpe?g|webp)$/i.test(first.name)) {
      setUploadNotice(`Image selected (${first.name}). Open Picture Studio to convert to PDF.`);
      onNavigate('picture-studio');
    } else {
      onOpenDocumentInStudio(first.name, sizeLabel);
      setUploadNotice(`Registered ${first.name} (${sizeLabel}) in workspace.`);
    }
  };

  const runCopilotAction = (mode: 'summarize' | 'extract' | 'action-items') => {
    if (pages.length === 0) {
      setAiMode(mode);
      setAiOutput('Please upload a document first so Document Copilot can analyze its pages.');
      return;
    }
    setAiMode(mode);
    setIsAiLoading(true);
    setCopiedSummary(false);

    window.setTimeout(() => {
      const headings = pages.map((p, idx) => `Page ${idx + 1}: ${p.title}`);
      const allBlocks = pages.flatMap((p) => p.blocks);
      const metrics = allBlocks.flatMap((b) => b.metrics ?? []);
      const notes = allBlocks.filter((b) => b.kind === 'note' || b.kind === 'highlight');
      const checkboxes = allBlocks.filter((b) => b.kind === 'checkbox');
      const paragraphs = allBlocks.filter((b) => b.kind === 'paragraph');

      if (mode === 'summarize') {
        const extracted = pages
          .map((p) => p.extractedText?.trim() || '')
          .filter(Boolean)
          .join(' ');
        const lead =
          extracted.length > 0
            ? `${extracted.slice(0, 420)}${extracted.length > 420 ? '…' : ''}`
            : paragraphs[0]?.text ?? 'No body text found in active document.';
        setAiOutput(
          `${documentName} — ${pages.length} page${pages.length === 1 ? '' : 's'}\n\n` +
            `Executive Summary:\n${lead}\n\n` +
            `Sections:\n${headings.map((h) => `• ${h}`).join('\n')}`,
        );
      } else if (mode === 'extract') {
        const allText = pages.map((p) => p.extractedText || '').join(' ');
        const numbers = Array.from(
          new Set(allText.match(/[$€£]\s?\d[\d.,]*[KMB]?|\b\d+(?:\.\d+)?%/g) || []),
        ).slice(0, 8);
        const metricLines = metrics.length
          ? metrics.map((m) => `• ${m.label}: ${m.value}`).join('\n')
          : numbers.length
            ? numbers.map((n) => `• Found figure: ${n}`).join('\n')
            : '• No structured KPI numbers detected on current pages.';
        setAiOutput(
          `Extracted Data Points (${documentName}):\n\n` +
            `${metricLines}\n` +
            `• Total Pages: ${pages.length}\n` +
            `• Watermarked Pages: ${pages.filter((p) => p.watermark).length}\n` +
            `• Rotated Pages: ${pages.filter((p) => p.rot !== 0).length}`,
        );
      } else {
        const items: string[] = [];
        notes.forEach((n) => items.push(`• Review note: ${n.text}`));
        checkboxes.forEach((c) =>
          items.push(`• ${c.checked ? '[Done]' : '[Open]'} ${c.text}`),
        );
        if (items.length === 0) {
          items.push('• Confirm final figures across all pages before export.');
          items.push('• Add signature overlay on the final approval page.');
          items.push('• Export PDF locally via pdf-lib with zero server upload.');
        }
        setAiOutput(`Action Items (${documentName}):\n\n${items.join('\n')}`);
      }
      setIsAiLoading(false);
    }, 220);
  };

  const quickTools = [
    {
      title: 'Merge PDF',
      desc: 'Combine reports & pages',
      icon: GitMerge,
      onClick: () => onNavigate('pdf-studio'),
    },
    {
      title: 'Split & Extract',
      desc: 'Isolate any single page',
      icon: Scissors,
      onClick: () => onNavigate('pdf-studio'),
    },
    {
      title: 'Rotate Pages',
      desc: 'Fix orientation by 90°',
      icon: RotateCw,
      onClick: () => onNavigate('pdf-studio'),
    },
    {
      title: 'Sign & Certify',
      desc: 'Place local signature',
      icon: Signature,
      onClick: () => onNavigate('pdf-studio'),
    },
    {
      title: 'Watermark & Redact',
      desc: 'Protect confidential data',
      icon: Stamp,
      onClick: () => onNavigate('pdf-studio'),
    },
    {
      title: 'Images to PDF',
      desc: 'PNG & JPEG to A4 PDF',
      icon: Images,
      onClick: () => onNavigate('picture-studio'),
    },
    {
      title: 'Word to PDF',
      desc: 'Draft memo & export',
      icon: FileText,
      onClick: () => onNavigate('word-studio'),
    },
    {
      title: 'Edit Document',
      desc: 'Full 3-pane PDF Studio',
      icon: FileEdit,
      onClick: () => onNavigate('pdf-studio'),
    },
  ];

  return (
    <div className="flex-1 px-4 sm:px-6 py-5 max-w-7xl w-full mx-auto flex flex-col gap-5">
      {/* Compact Workspace Heading */}
      <div className="flex flex-col sm:flex-row sm:items-end sm:justify-between gap-3">
        <div>
          <h1 className="ultron-title-glow font-headline text-2xl font-semibold text-light-on-surface dark:text-dark-on-surface tracking-tight">
            Workspace Dashboard
          </h1>
          <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5">
            Upload, analyze, edit, and export documents with instant browser performance.
          </p>
        </div>
        <button
          type="button"
          onClick={() => onNavigate('pdf-studio')}
          className="ultron-glow-cta inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-xs font-medium hover:opacity-90 transition-opacity cursor-pointer whitespace-nowrap shrink-0"
        >
          <span>Open PDF Studio</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>

      {/* Main Bento Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
        {/* Bento 1: Quick Workspace Upload (8 cols) */}
        <section className="lg:col-span-8 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <CloudUpload className="w-4 h-4 text-light-primary dark:text-dark-primary" />
              <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                Quick Workspace Upload
              </h2>
            </div>
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Drag &amp; Drop
            </span>
          </div>

          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDragging(true);
            }}
            onDragLeave={() => setIsDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDragging(false);
              handleFiles(e.dataTransfer.files);
            }}
            className={`rounded-xl border border-dashed p-6 sm:p-8 flex flex-col items-center text-center gap-3 transition-colors duration-150 ${
              isDragging
                ? 'border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container-high'
                : 'border-light-outline-variant dark:border-dark-outline bg-light-surface-container-low/60 dark:bg-dark-surface-container/60'
            }`}
          >
            <input
              id="bento-file-input"
              type="file"
              multiple
              accept=".pdf,.doc,.docx,.ppt,.pptx,.jpg,.jpeg,.png,.webp"
              onChange={(e) => {
                handleFiles(e.target.files);
                e.target.value = '';
              }}
              className="sr-only"
            />
            <div className="w-12 h-12 rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center">
              <CloudUpload className="w-6 h-6" />
            </div>
            <div>
              <p className="font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                Drop your documents here
              </p>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                or{' '}
                <label
                  htmlFor="bento-file-input"
                  className="text-light-primary dark:text-dark-primary font-medium underline underline-offset-2 cursor-pointer"
                >
                  browse from your computer
                </label>
              </p>
            </div>
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              PDF · DOCX · PPTX · JPG / PNG · WEBP
            </p>
            <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Up to 20 MB per file · Encrypted local session
            </p>
            {uploadNotice && (
              <p className="font-mono text-xs text-light-success dark:text-dark-success mt-1">
                {uploadNotice}
              </p>
            )}
          </div>

          {/* Active File Queue */}
          {libraryDocs.length > 0 && (
            <div className="flex flex-col gap-2.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface tabular-nums">
                  {libraryDocs.length} file{libraryDocs.length === 1 ? '' : 's'} loaded in workspace
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onNavigate('pdf-studio')}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer hover:opacity-90"
                  >
                    <span>Open Full Editor</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={onSyncCloud}
                    disabled={isSyncing}
                    className="px-3 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary cursor-pointer disabled:opacity-50"
                  >
                    {isSyncing
                      ? 'Syncing...'
                      : storageMode === 'supabase'
                        ? 'Save to Supabase'
                        : 'Save to Cloud'}
                  </button>
                </div>
              </div>

              <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant border border-light-outline-variant dark:border-dark-outline-variant rounded-lg overflow-hidden">
                {libraryDocs.slice(0, 4).map((doc) => (
                  <div
                    key={doc.id}
                    className="px-3.5 py-2.5 flex items-center justify-between gap-3 bg-light-surface-container-low/40 dark:bg-dark-surface-container/40 hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <FileStack className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                          {doc.name}
                        </p>
                        <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                          {doc.size} · {doc.pages} pages
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          onOpenDocumentInStudio(doc.name, doc.size);
                          onNavigate('pdf-studio');
                        }}
                        className="px-2.5 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant text-[11px] font-medium text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary cursor-pointer"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDocument(doc.id)}
                        aria-label={`Remove ${doc.name}`}
                        className="p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </section>

        {/* Bento 2: Document Copilot (4 cols) */}
        <section className="lg:col-span-4 ultron-glow-active rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bot className="w-4 h-4 text-light-primary dark:text-dark-primary" />
              <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                Document Copilot
              </h2>
            </div>
            <span className="font-mono text-[11px] text-light-primary dark:text-dark-primary">
              Instant Assist
            </span>
          </div>

          <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
            {documentName ? (
              <>
                Analyze <span className="font-medium text-light-on-surface dark:text-dark-on-surface">{documentName}</span> to summarize pages, extract KPI figures, or list action items.
              </>
            ) : (
              'Upload a document in the workspace to summarize pages, extract KPI figures, or list action items.'
            )}
          </p>

          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => runCopilotAction('summarize')}
              disabled={isAiLoading}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                aiMode === 'summarize'
                  ? 'border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container-high text-light-primary dark:text-dark-on-surface'
                  : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>Summarize</span>
            </button>
            <button
              type="button"
              onClick={() => runCopilotAction('extract')}
              disabled={isAiLoading}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                aiMode === 'extract'
                  ? 'border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container-high text-light-primary dark:text-dark-on-surface'
                  : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Extract Data</span>
            </button>
            <button
              type="button"
              onClick={() => runCopilotAction('action-items')}
              disabled={isAiLoading}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                aiMode === 'action-items'
                  ? 'border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container-high text-light-primary dark:text-dark-on-surface'
                  : 'border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
              }`}
            >
              <Zap className="w-3.5 h-3.5" />
              <span>Action Items</span>
            </button>
          </div>

          <div className="flex-1 min-h-[160px] rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container p-3.5 flex flex-col">
            {isAiLoading ? (
              <div className="m-auto text-xs font-mono text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Analyzing document contents...
              </div>
            ) : aiOutput ? (
              <>
                <div className="flex items-center justify-between mb-2">
                  <span className="font-mono text-[11px] text-light-primary dark:text-dark-primary">
                    Document Insight
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(aiOutput);
                      setCopiedSummary(true);
                      window.setTimeout(() => setCopiedSummary(false), 1800);
                    }}
                    className="inline-flex items-center gap-1 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
                  >
                    {copiedSummary ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copiedSummary ? 'Copied' : 'Copy'}</span>
                  </button>
                </div>
                <pre className="whitespace-pre-wrap font-body text-xs text-light-on-surface dark:text-dark-on-surface leading-relaxed">
                  {aiOutput}
                </pre>
              </>
            ) : (
              <div className="m-auto flex flex-col items-center text-center gap-2 text-light-on-surface-variant dark:text-dark-on-surface-variant">
                <Sparkles className="w-5 h-5 opacity-70" />
                <span className="text-xs">Select an action above to inspect your active PDF.</span>
              </div>
            )}
          </div>
        </section>

        {/* Bento 3: Quick PDF Actions Toolkit (8 cols) */}
        <section className="lg:col-span-8 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between">
            <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
              Quick PDF Actions
            </h2>
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Toolkit
            </span>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {quickTools.map((tool) => {
              const Icon = tool.icon;
              return (
                <button
                  key={tool.title}
                  type="button"
                  onClick={tool.onClick}
                  className="text-left rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/50 dark:bg-dark-surface-container/60 hover:border-light-primary dark:hover:border-dark-primary p-3.5 flex flex-col gap-2.5 transition-colors duration-150 cursor-pointer"
                >
                  <div className="w-8 h-8 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center">
                    <Icon className="w-4 h-4" />
                  </div>
                  <div>
                    <p className="font-label text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                      {tool.title}
                    </p>
                    <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 leading-snug">
                      {tool.desc}
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Bento 4: Workspace Storage (4 cols) */}
        <section className="lg:col-span-4 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <HardDrive className="w-4 h-4 text-light-primary dark:text-dark-primary" />
              <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                Workspace Storage
              </h2>
            </div>
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Free Tier
            </span>
          </div>

          <div className="flex items-center gap-4">
            <div className="w-20 h-20 rounded-full border-4 border-light-primary-container/25 dark:border-dark-primary/30 flex flex-col items-center justify-center shrink-0">
              <span className="font-headline text-lg font-semibold text-light-on-surface dark:text-dark-on-surface tabular-nums leading-none">
                {usagePercent}%
              </span>
              <span className="font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1">
                used
              </span>
            </div>

            <div className="flex-1 flex flex-col gap-1.5 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Used Storage
                </span>
                <span className="font-mono tabular-nums text-light-on-surface dark:text-dark-on-surface">
                  {storageUsedMB} MB
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Free Allowance
                </span>
                <span className="font-mono tabular-nums text-light-on-surface dark:text-dark-on-surface">
                  {FREE_LIMIT_MB} MB
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Active Documents
                </span>
                <span className="font-mono tabular-nums text-light-on-surface dark:text-dark-on-surface">
                  {libraryDocs.length} files
                </span>
              </div>
            </div>
          </div>

          <div className="w-full h-2 rounded-full bg-light-surface-container-high dark:bg-dark-surface-container-high overflow-hidden">
            <div
              className="h-full rounded-full bg-light-primary-container dark:bg-dark-primary transition-all duration-200"
              style={{ width: `${usagePercent}%` }}
            />
          </div>

          <div className="mt-auto pt-1 flex items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              {storageMode === 'supabase' ? 'Synced to Supabase' : 'Firebase Cloud Sync'}
            </span>
            <button
              type="button"
              onClick={() => onNavigate('settings')}
              className="font-medium text-light-primary dark:text-dark-primary hover:underline cursor-pointer whitespace-nowrap"
            >
              Manage
            </button>
          </div>
        </section>

        {/* Bento 5: Document Library (8 cols) */}
        <section className="lg:col-span-8 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low overflow-hidden flex flex-col">
          <div className="px-5 py-3.5 border-b border-light-outline-variant dark:border-dark-outline-variant flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <FileStack className="w-4 h-4 text-light-primary dark:text-dark-primary" />
              <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                Document Library
              </h2>
            </div>

            <div className="flex items-center gap-1 p-0.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              {(
                [
                  { id: 'all', label: `All (${libraryDocs.length})` },
                  { id: 'starred', label: 'Starred' },
                  { id: 'recent', label: 'Recent' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setFilterTab(tab.id)}
                  className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    filterTab === tab.id
                      ? 'bg-light-surface-container-lowest dark:bg-dark-surface-container-high text-light-on-surface dark:text-dark-on-surface'
                      : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {filteredDocs.length === 0 ? (
            <div className="p-8 flex flex-col items-center text-center gap-2.5">
              <FileStack className="w-7 h-7 text-light-on-surface-variant dark:text-dark-on-surface-variant opacity-60" />
              <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface">
                No documents found
              </p>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant max-w-xs">
                {filterTab === 'starred'
                  ? 'Star your important documents to find them quickly here.'
                  : 'Upload or drag a PDF into the workspace above to get started.'}
              </p>
            </div>
          ) : (
            <div className="divide-y divide-light-outline-variant dark:divide-dark-outline-variant">
              {filteredDocs.map((doc) => (
                <div
                  key={doc.id}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-light-surface-container-low/60 dark:hover:bg-dark-surface-container/60 transition-colors"
                >
                  <button
                    type="button"
                    onClick={() => {
                      onOpenDocumentInStudio(doc.name, doc.size);
                      onNavigate('pdf-studio');
                    }}
                    className="flex items-center gap-3 min-w-0 text-left cursor-pointer"
                  >
                    <FileText className="w-4 h-4 text-light-primary dark:text-dark-primary shrink-0" />
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-light-on-surface dark:text-dark-on-surface truncate">
                        {doc.name}
                      </p>
                      <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                        {doc.size} · {doc.pages} pages · {doc.updatedAt}
                      </p>
                    </div>
                  </button>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => onToggleStar(doc.id)}
                      aria-label={doc.isStarred ? 'Remove star' : 'Star document'}
                      className={`p-1 rounded transition-colors cursor-pointer ${
                        doc.isStarred
                          ? 'text-amber-500 dark:text-amber-400'
                          : 'text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                      }`}
                    >
                      <Star className="w-4 h-4" fill={doc.isStarred ? 'currentColor' : 'none'} />
                    </button>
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
                    <button
                      type="button"
                      onClick={() => onDeleteDocument(doc.id)}
                      aria-label={`Delete ${doc.name}`}
                      className="p-1 text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-error dark:hover:text-dark-error cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        {/* Bento 6: Workflow Presets (4 cols) */}
        <section className="lg:col-span-4 rounded-xl border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-5 flex flex-col gap-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Zap className="w-4 h-4 text-light-primary dark:text-dark-primary" />
              <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">
                Workflow Presets
              </h2>
            </div>
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
              Automate
            </span>
          </div>

          <div className="flex flex-col gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('pdf-studio')}
              className="w-full text-left rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/50 dark:bg-dark-surface-container/60 hover:border-light-primary dark:hover:border-dark-primary p-3.5 flex items-center gap-3 transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center shrink-0">
                <GitMerge className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Multi-PDF Combine
                </p>
                <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Merge reports, attachments &amp; covers in one stream.
                </p>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('pdf-studio')}
              className="w-full text-left rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/50 dark:bg-dark-surface-container/60 hover:border-light-primary dark:hover:border-dark-primary p-3.5 flex items-center gap-3 transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center shrink-0">
                <Signature className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Sign &amp; Certify Flow
                </p>
                <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Place signature overlay, date &amp; watermark.
                </p>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
            </button>

            <button
              type="button"
              onClick={() => onNavigate('picture-studio')}
              className="w-full text-left rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low/50 dark:bg-dark-surface-container/60 hover:border-light-primary dark:hover:border-dark-primary p-3.5 flex items-center gap-3 transition-colors cursor-pointer"
            >
              <div className="w-8 h-8 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center shrink-0">
                <Images className="w-4 h-4" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-semibold text-light-on-surface dark:text-dark-on-surface">
                  Image Batch to PDF
                </p>
                <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Turn scans and PNGs into a single A4 PDF.
                </p>
              </div>
              <ArrowRight className="w-3.5 h-3.5 text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0" />
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
