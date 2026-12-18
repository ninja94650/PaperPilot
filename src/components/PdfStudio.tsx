import React, { useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckSquare,
  Copy,
  Download,
  FilePlus2,
  FileText,
  GitMerge,
  Highlighter,
  Image as ImageIcon,
  Link2,
  Lock,
  Minus,
  MousePointer2,
  PenTool,
  Plus,
  Redo2,
  RotateCw,
  Scissors,
  Signature,
  SplitSquareHorizontal,
  Stamp,
  StickyNote,
  Strikethrough,
  Trash2,
  Type,
  Undo2,
  Upload,
  X,
} from 'lucide-react';
import { clonePages } from '../data/initialDocument';
import type {
  DrawingStroke,
  EditorTool,
  PageBlock,
  PdfPageItem,
  PdfProtectionOptions,
  RibbonTab,
} from '../types/paperpilot';
import {
  exportPagesToPdf,
  readUploadedPdfInfo,
  mergePdfs,
  splitPdfIntoPages,
  extractPagesFromPdf,
} from '../utils/pdfEngine';

interface PdfStudioProps {
  documentName: string;
  documentSize: string;
  pages: PdfPageItem[];
  storageMode: 'firebase-cloud' | 'supabase';
  autosaveTimestamp: number | null;
  onDocumentMetaChange: (name: string, size: string) => void;
  onPagesChange: (nextPages: PdfPageItem[], note?: string) => void;
  onRecordRevision: (label: string, pageCount: number) => void;
  onDeleteActiveDocument: () => void;
}

const TOOL_LABELS: Record<EditorTool, string> = {
  select: 'Select',
  text: 'Add text',
  highlight: 'Highlight',
  draw: 'Draw',
  redact: 'Redact',
};

export function PdfStudio({
  documentName,
  documentSize,
  pages,
  storageMode,
  autosaveTimestamp,
  onDocumentMetaChange,
  onPagesChange,
  onRecordRevision,
  onDeleteActiveDocument,
}: PdfStudioProps) {
  const [activeTab, setActiveTab] = useState<RibbonTab>('home');
  const [activeTool, setActiveTool] = useState<EditorTool>('select');
  const [activePageIdx, setActivePageIdx] = useState(0);
  const [zoom, setZoom] = useState(100);
  const [statusBadge, setStatusBadge] = useState('Saved · v4');
  const [statusTone, setStatusTone] = useState<'success' | 'warning' | 'primary'>('success');
  const [ribbonNote, setRibbonNote] = useState('pdf-lib browser engine · Click any page to edit');
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false);
  const [showDeleteDocConfirm, setShowDeleteDocConfirm] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [sourcePdfFile, setSourcePdfFile] = useState<File | null>(null);
  const [sourcePreviewLimited, setSourcePreviewLimited] = useState(false);
  const [mergeQueue, setMergeQueue] = useState<File[]>([]);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<PdfPageItem[][]>([]);
  const [redoStack, setRedoStack] = useState<PdfPageItem[][]>([]);

  // Protection & Inspector switches
  const [protection, setProtection] = useState<PdfProtectionOptions>({
    passwordEnabled: false,
    passwordHint: '',
    flattenAnnotations: true,
    preserveBookmarks: true,
  });

  // Modals
  const [signatureModalOpen, setSignatureModalOpen] = useState(false);
  const [signatureName, setSignatureName] = useState('Alex Kim');
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordInput, setPasswordInput] = useState('');

  // Drawing state
  const [activeStroke, setActiveStroke] = useState<{
    pageIdx: number;
    stroke: DrawingStroke;
  } | null>(null);

  const pageRefs = useRef<(HTMLElement | null)[]>([]);
  const openPdfInputRef = useRef<HTMLInputElement>(null);
  const mergePdfInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const safeActiveIdx = Math.min(activePageIdx, Math.max(0, pages.length - 1));
  const currentPage = pages[safeActiveIdx] ?? pages[0];

  const commitPages = (
    nextPages: PdfPageItem[],
    badge: string,
    note?: string,
    tone: 'success' | 'warning' | 'primary' = 'warning',
  ) => {
    setUndoStack((prev) => [...prev.slice(-19), clonePages(pages)]);
    setRedoStack([]);
    onPagesChange(nextPages, note);
    setStatusBadge(badge);
    setStatusTone(tone);
    if (note) setRibbonNote(note);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const previous = undoStack[undoStack.length - 1];
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, clonePages(pages)]);
    onPagesChange(previous);
    setActivePageIdx((idx) => Math.min(idx, Math.max(0, previous.length - 1)));
    setStatusBadge('Edited · Undid last step');
    setStatusTone('warning');
    setRibbonNote('Reverted last document change');
  };

  const handleRedo = () => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, clonePages(pages)]);
    onPagesChange(next);
    setActivePageIdx((idx) => Math.min(idx, Math.max(0, next.length - 1)));
    setStatusBadge('Edited · Redid change');
    setStatusTone('warning');
    setRibbonNote('Reapplied document change');
  };

  const updateZoom = (next: number) => {
    const clamped = Math.max(75, Math.min(125, next));
    setZoom(clamped);
  };

  const scrollToPage = (idx: number) => {
    setActivePageIdx(idx);
    const el = pageRefs.current[idx];
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const selectTool = (tool: EditorTool) => {
    setActiveTool(tool);
    setRibbonNote(`Active tool: ${TOOL_LABELS[tool]}`);
  };

  const addBlockToActivePage = (block: PageBlock, badge: string, note: string) => {
    const next = clonePages(pages);
    next[safeActiveIdx].blocks.push(block);
    commitPages(next, badge, note);
  };

  const updateBlockText = (pageIdx: number, blockId: string, newText: string) => {
    const next = clonePages(pages);
    const block = next[pageIdx]?.blocks.find((b) => b.id === blockId);
    if (!block || block.text === newText) return;
    block.text = newText;
    if (block.kind === 'heading') {
      next[pageIdx].title = newText.trim() || `Page ${pageIdx + 1}`;
    }
    commitPages(next, 'Edited · Unsaved', `Updated text on Page ${pageIdx + 1}`);
  };

  const toggleCheckboxBlock = (pageIdx: number, blockId: string) => {
    const next = clonePages(pages);
    const block = next[pageIdx]?.blocks.find((b) => b.id === blockId);
    if (!block) return;
    block.checked = !block.checked;
    commitPages(next, 'Edited · Form updated', `Toggled checkbox on Page ${pageIdx + 1}`);
  };

  const removeBlock = (pageIdx: number, blockId: string) => {
    const next = clonePages(pages);
    next[pageIdx].blocks = next[pageIdx].blocks.filter((b) => b.id !== blockId);
    commitPages(next, 'Edited · Element removed', `Removed block from Page ${pageIdx + 1}`);
  };

  const handleAddText = () => {
    selectTool('text');
    addBlockToActivePage(
      {
        id: `blk-${Date.now()}`,
        kind: 'textbox',
        text: 'New text box — click to edit online.',
      },
      'Edited · Text added',
      `Text box placed on Page ${safeActiveIdx + 1}`,
    );
  };

  const handleAddImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    const isPng = file.type === 'image/png' || file.name.toLowerCase().endsWith('.png');
    const isJpeg =
      file.type === 'image/jpeg' ||
      /\.jpe?g$/i.test(file.name);
    if (!isPng && !isJpeg) {
      setStatusBadge('Image not supported');
      setStatusTone('warning');
      setRibbonNote('Choose a PNG or JPEG image. WebP and other formats are not supported here yet.');
      return;
    }
    if (file.size > 8 * 1024 * 1024) {
      setStatusBadge('Image too large');
      setStatusTone('warning');
      setRibbonNote('Choose an image smaller than 8 MB to keep the browser workspace responsive.');
      return;
    }

    try {
      const imageData = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () =>
          typeof reader.result === 'string'
            ? resolve(reader.result)
            : reject(new Error('Unable to read image.'));
        reader.onerror = () => reject(new Error('Unable to read image.'));
        reader.readAsDataURL(file);
      });
      addBlockToActivePage(
        {
          id: `blk-${Date.now()}`,
          kind: 'image',
          text: file.name,
          imageData,
        },
        'Edited · Image inserted',
        `Inserted ${file.name} on Page ${safeActiveIdx + 1}; image data stays in this browser session until saved or exported.`,
      );
    } catch {
      setStatusBadge('Image import failed');
      setStatusTone('warning');
      setRibbonNote('The selected image could not be read. Try another PNG or JPEG file.');
    }
  };

  const handleAddLink = () => {
    addBlockToActivePage(
      {
        id: `blk-${Date.now()}`,
        kind: 'link',
        text: 'https://paperpilot.app/reference',
      },
      'Edited · Hyperlink added',
      `Hyperlink added to Page ${safeActiveIdx + 1}`,
    );
  };

  const handleAddHighlight = () => {
    selectTool('highlight');
    addBlockToActivePage(
      {
        id: `blk-${Date.now()}`,
        kind: 'highlight',
        text: 'Highlighted excerpt — click to edit or double-check figures.',
      },
      'Edited · Highlight added',
      `Highlight annotation added to Page ${safeActiveIdx + 1}`,
    );
  };

  const handleAddStrikeout = () => {
    addBlockToActivePage(
      {
        id: `blk-${Date.now()}`,
        kind: 'strikeout',
        text: 'Deprecated clause marked for removal',
      },
      'Edited · Strikeout added',
      `Strikeout added to Page ${safeActiveIdx + 1}`,
    );
  };

  const handleAddNote = () => {
    addBlockToActivePage(
      {
        id: `blk-${Date.now()}`,
        kind: 'note',
        text: 'Sticky Note: Review figures before final sign-off.',
      },
      'Edited · Note added',
      `Sticky note added to Page ${safeActiveIdx + 1}`,
    );
  };

  const handleAddCheckbox = () => {
    addBlockToActivePage(
      {
        id: `blk-${Date.now()}`,
        kind: 'checkbox',
        text: 'Interactive Checkbox / Form Field',
        checked: false,
      },
      'Edited · Form field added',
      `Form checkbox placed on Page ${safeActiveIdx + 1}`,
    );
  };

  const handleAddSignatureConfirm = () => {
    const cleanName = signatureName.trim() || 'Authorized Signatory';
    addBlockToActivePage(
      {
        id: `blk-${Date.now()}`,
        kind: 'signature',
        text: `/s/ ${cleanName}`,
        meta: 'Signed locally via pdf-lib · Dec 16, 2026',
      },
      'Edited · Signature overlay added',
      `Signature text overlay placed on Page ${safeActiveIdx + 1}`,
    );
    setSignatureModalOpen(false);
  };

  const handleRotatePage = () => {
    const next = clonePages(pages);
    next[safeActiveIdx].rot = (next[safeActiveIdx].rot + 90) % 360;
    commitPages(
      next,
      `Edited · Rotated ${next[safeActiveIdx].rot}°`,
      `Page ${safeActiveIdx + 1} rotated to ${next[safeActiveIdx].rot}°`,
    );
  };

  const handleToggleWatermark = () => {
    const next = clonePages(pages);
    next[safeActiveIdx].watermark = !next[safeActiveIdx].watermark;
    const isNowOn = next[safeActiveIdx].watermark;
    commitPages(
      next,
      isNowOn ? 'Edited · Watermark enabled' : 'Edited · Watermark removed',
      `Watermark ${isNowOn ? 'added to' : 'removed from'} Page ${safeActiveIdx + 1}`,
    );
  };

  const handleInsertPage = () => {
    const nextNum = pages.length + 1;
    const next = clonePages(pages);
    next.push({
      id: `page-${Date.now()}`,
      title: `Inserted Page ${nextNum}`,
      rot: 0,
      watermark: false,
      drawings: [],
      blocks: [
        {
          id: `blk-h-${Date.now()}`,
          kind: 'heading',
          text: `Inserted Page ${nextNum}`,
        },
        {
          id: `blk-p-${Date.now()}`,
          kind: 'paragraph',
          text: 'Click anywhere to add PDF content or annotations.',
        },
      ],
    });
    commitPages(next, 'Edited · Page inserted', `Inserted Page ${nextNum}`);
    setTimeout(() => scrollToPage(next.length - 1), 60);
  };

  const handleDuplicatePage = () => {
    const source = clonePages(pages)[safeActiveIdx];
    if (!source) return;
    const copy: PdfPageItem = {
      ...source,
      id: `page-dup-${Date.now()}`,
      title: `${source.title} (Copy)`,
      blocks: source.blocks.map((b, i) => ({
        ...b,
        id: `${b.id}-dup-${Date.now()}-${i}`,
      })),
      drawings: source.drawings.map((d, i) => ({
        ...d,
        id: `${d.id}-dup-${Date.now()}-${i}`,
      })),
    };
    const next = clonePages(pages);
    next.splice(safeActiveIdx + 1, 0, copy);
    commitPages(next, 'Edited · Page duplicated', `Duplicated Page ${safeActiveIdx + 1}`);
    setTimeout(() => scrollToPage(safeActiveIdx + 1), 60);
  };

  const handleMovePage = (dir: -1 | 1) => {
    const targetIdx = safeActiveIdx + dir;
    if (targetIdx < 0 || targetIdx >= pages.length) return;
    const next = clonePages(pages);
    const tmp = next[targetIdx];
    next[targetIdx] = next[safeActiveIdx];
    next[safeActiveIdx] = tmp;
    commitPages(
      next,
      dir === -1 ? 'Reordered · Page moved up' : 'Reordered · Page moved down',
      `Moved page to position ${targetIdx + 1}`,
    );
    setActivePageIdx(targetIdx);
  };

  const handleDeleteConfirm = () => {
    setShowDeleteConfirm(false);
    if (pages.length <= 1) {
      setRibbonNote('Cannot delete the only remaining page');
      return;
    }
    const next = clonePages(pages);
    next.splice(safeActiveIdx, 1);
    const nextIdx = Math.max(0, safeActiveIdx - 1);
    commitPages(next, 'Unsaved · Page removed', `Deleted Page ${safeActiveIdx + 1}`);
    setActivePageIdx(nextIdx);
  };

  const handleOpenPdfFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFiles = Array.from(e.target.files ?? []);
    if (!selectedFiles.length) return;
    if (selectedFiles.length > 1) {
      const invalid = selectedFiles.find((file) => file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'));
      e.target.value = '';
      if (invalid) {
        setStatusBadge('Invalid file selected');
        setStatusTone('warning');
        setRibbonNote(`"${invalid.name}" is not a PDF. Select PDF files only.`);
        return;
      }
      setMergeQueue((previous) => [...previous, ...selectedFiles]);
      setStatusBadge('Multiple PDFs selected');
      setStatusTone('primary');
      setRibbonNote(`${selectedFiles.length} PDFs selected. Arrange their order and build the merged preview below.`);
      return;
    }
    const file = selectedFiles[0];
    try {
      const info = await readUploadedPdfInfo(file);
      setSourcePdfFile(file);
      setSourcePreviewLimited(Boolean(info.previewWarning));
      onDocumentMetaChange(file.name, `${info.kb} KB`);
      const previewNote = info.previewWarning ? ` Preview warning: ${info.previewWarning}` : '';
      // Opening a different file starts a new history boundary: Undo must never
      // restore pages from the document that was previously open.
      setUndoStack([]);
      setRedoStack([]);
      setActivePageIdx(0);
      onPagesChange(info.pages, `Loaded ${file.name} (${info.pageCount} page${info.pageCount === 1 ? '' : 's'}) locally.${previewNote}`);
      setStatusBadge(info.previewWarning ? 'Opened · Preview limited' : 'Opened · Online editing');
      setStatusTone(info.previewWarning ? 'warning' : 'primary');
      setRibbonNote(info.previewWarning || `Loaded ${file.name} · ${info.pageCount} pages`);
      onRecordRevision(`Opened ${file.name}`, info.pages.length);
    } catch (error) {
      setStatusBadge('Open failed');
      setStatusTone('warning');
      setRibbonNote(error instanceof Error ? error.message : 'Unable to open this PDF. Check that the file is valid and not damaged.');
    } finally {
      e.target.value = '';
    }
  };

  const handleMergePdfFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files ?? []);
    e.target.value = '';
    if (!files.length) return;
    const invalid = files.find((file) => file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf'));
    if (invalid) {
      setStatusBadge('Invalid file selected');
      setStatusTone('warning');
      setRibbonNote(`"${invalid.name}" is not a PDF. Select PDF files only.`);
      return;
    }
    setMergeQueue((previous) => {
      const known = new Set(previous.map((file) => `${file.name}:${file.size}:${file.lastModified}`));
      const additions = files.filter((file) => !known.has(`${file.name}:${file.size}:${file.lastModified}`));
      return [...previous, ...additions];
    });
    setStatusBadge('Merge queue ready');
    setStatusTone('primary');
    setRibbonNote(`${files.length} PDF file(s) added. Arrange the source order, then build a merged preview.`);
  };

  const moveMergeQueueItem = (index: number, direction: -1 | 1) => {
    setMergeQueue((previous) => {
      const target = index + direction;
      if (target < 0 || target >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  const handleBuildMergedPreview = async () => {
    if (!mergeQueue.length) return;
    setIsExporting(true);
    try {
      // One or more selected PDFs become a single working document. The
      // resulting source file remains in memory so page operations work on it.
      const result = await mergePdfs(mergeQueue);
      const mergedBytes = result.bytes.slice().buffer as ArrayBuffer;
      const mergedFile = new File([mergedBytes], result.filename, { type: 'application/pdf' });
      const info = await readUploadedPdfInfo(mergedFile);
      setSourcePdfFile(mergedFile);
      setSourcePreviewLimited(Boolean(info.previewWarning));
      onDocumentMetaChange(result.filename, Math.max(1, Math.round(mergeQueue.reduce((sum, file) => sum + file.size, 0) / 1024)) + ' KB');
      setUndoStack([]);
      setRedoStack([]);
      setActivePageIdx(0);
      onPagesChange(
        info.pages,
        `Merged preview built from ${mergeQueue.length} PDF file(s), ${result.pageCount ?? info.pageCount} pages. Reorder individual pages in Organize before exporting.${info.previewWarning ? ' ' + info.previewWarning : ''}`,
      );
      setStatusBadge('Merged preview ready');
      setStatusTone(info.previewWarning ? 'warning' : 'success');
      setRibbonNote(`Preview ready · ${mergeQueue.length} source file(s) · ${result.pageCount ?? info.pageCount} pages · use Organize to reallocate pages, then Export PDF.`);
      onRecordRevision(`Prepared merged preview from ${mergeQueue.length} PDFs`, result.pageCount ?? info.pageCount);
      setMergeQueue([]);
    } catch (error) {
      setStatusBadge('Merge preview failed');
      setStatusTone('warning');
      setRibbonNote(error instanceof Error ? error.message : 'Unable to build the merged PDF preview.');
    } finally {
      setIsExporting(false);
    }
  };
  const handleExportPdf = async () => {
    if (sourcePreviewLimited) {
      setStatusBadge('Export blocked · Preview incomplete');
      setStatusTone('warning');
      setRibbonNote('This PDF could not be fully rendered. Exporting the placeholder preview would discard original page content. Reopen it in a supported browser or use the original PDF until full preview rendering succeeds.');
      return;
    }
    setIsExporting(true);
    try {
      await exportPagesToPdf(documentName, pages, protection);
      setStatusBadge('Exported · PDF ready');
      setStatusTone('success');
      setRibbonNote(`Exported ${documentName} via pdf-lib`);
      onRecordRevision(`Exported ${documentName}`, pages.length);
    } catch (error) {
      setStatusBadge('Export failed');
      setStatusTone('warning');
      setRibbonNote(error instanceof Error ? error.message : 'Unable to build the PDF. Please try again.');
    } finally {
      setIsExporting(false);
    }
  };

  const handleExtractPage = async (mode: 'split' | 'extract') => {
    if (!sourcePdfFile) {
      setStatusBadge('Open a PDF first');
      setStatusTone('warning');
      setRibbonNote('Open a source PDF before using Split or Extract. The original PDF is required to preserve page content.');
      return;
    }
    setIsExporting(true);
    try {
      const results = mode === 'split'
        ? await splitPdfIntoPages(sourcePdfFile)
        : [await extractPagesFromPdf(sourcePdfFile, String(safeActiveIdx + 1))];
      for (const result of results) {
        const buffer = result.bytes.slice().buffer as ArrayBuffer;
        const url = URL.createObjectURL(new Blob([buffer], { type: 'application/pdf' }));
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = result.filename;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 30000);
        // Space browser downloads so multiple split files are not dropped by the browser.
        if (mode === 'split') await new Promise((resolve) => window.setTimeout(resolve, 180));
      }
      setStatusBadge(mode === 'split' ? 'Split files downloaded' : 'Page extracted');
      setStatusTone('success');
      setRibbonNote(mode === 'split'
        ? `Split ${sourcePdfFile.name} into ${results.length} original-content PDF files.`
        : `Extracted original PDF page ${safeActiveIdx + 1} from ${sourcePdfFile.name}.`);
    } catch (error) {
      setStatusBadge(mode === 'split' ? 'Split failed' : 'Extract failed');
      setStatusTone('warning');
      setRibbonNote(error instanceof Error ? error.message : 'The requested PDF operation failed.');
    } finally {
      setIsExporting(false);
    }
  };

  // Pointer drawing handlers for Draw tool
  const handleCanvasPointerDown = (
    pageIdx: number,
    e: React.PointerEvent<SVGSVGElement>,
  ) => {
    if (activeTool !== 'draw') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setActivePageIdx(pageIdx);
    setActiveStroke({
      pageIdx,
      stroke: {
        id: `stroke-${Date.now()}`,
        points: [{ x, y }],
        color: '#4f46e5',
        width: 2.5,
      },
    });
  };

  const handleCanvasPointerMove = (
    pageIdx: number,
    e: React.PointerEvent<SVGSVGElement>,
  ) => {
    if (!activeStroke || activeStroke.pageIdx !== pageIdx) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    setActiveStroke((prev) =>
      prev
        ? {
            ...prev,
            stroke: {
              ...prev.stroke,
              points: [...prev.stroke.points, { x, y }],
            },
          }
        : null,
    );
  };

  const handleCanvasPointerUp = () => {
    if (!activeStroke) return;
    if (activeStroke.stroke.points.length > 1) {
      const next = clonePages(pages);
      next[activeStroke.pageIdx].drawings.push(activeStroke.stroke);
      commitPages(
        next,
        'Edited · Drawing added',
        `Freehand markup added on Page ${activeStroke.pageIdx + 1}`,
      );
    }
    setActiveStroke(null);
  };

  const statusColorClass =
    statusTone === 'success'
      ? 'text-light-success dark:text-dark-success'
      : statusTone === 'primary'
        ? 'text-light-primary dark:text-dark-primary'
        : 'text-light-warning dark:text-dark-warning';

  const ribbonToolBtnClass = (active: boolean) =>
    `inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded font-label text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
      active
        ? 'bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-on-surface'
        : 'border border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface'
    }`;

  const handleStartBlankPdf = () => {
    // A blank draft has no source PDF; prevent Split/Extract from acting on
    // the previously opened file and isolate its Undo/Redo history.
    setSourcePdfFile(null);
    setUndoStack([]);
    setRedoStack([]);
    setActivePageIdx(0);
    const blankPage: PdfPageItem = {
      id: `page-blank-${Date.now()}`,
      title: 'Untitled Document',
      rot: 0,
      watermark: false,
      drawings: [],
      blocks: [
        {
          id: `blank-h-${Date.now()}`,
          kind: 'heading',
          text: 'Untitled Document',
        },
        {
          id: `blank-p-${Date.now()}`,
          kind: 'paragraph',
          text: 'Click anywhere on this page to start typing, or use the ribbon above to annotate and export.',
        },
      ],
    };
    onDocumentMetaChange('Untitled_Document.pdf', '1 KB');
    onPagesChange([blankPage], 'Started blank PDF document');
    setStatusBadge('Draft · Unsaved');
    setStatusTone('warning');
    onRecordRevision('Created blank PDF document', 1);
  };

  if (pages.length === 0 || !currentPage) {
    return (
      <div className="flex-1 px-4 sm:px-6 py-10 max-w-4xl w-full mx-auto flex flex-col items-center justify-center">
        <div className="w-full rounded-xl border border-dashed border-light-outline dark:border-dark-outline bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-10 flex flex-col items-center text-center gap-4">
          <div className="w-14 h-14 rounded-xl bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-primary dark:text-dark-primary flex items-center justify-center">
            <Upload className="w-7 h-7" aria-hidden="true" />
          </div>
          <div>
            <h1 className="ultron-title-glow font-headline text-xl font-semibold text-light-on-surface dark:text-dark-on-surface">
              Upload a document to get started
            </h1>
            <p className="text-sm text-light-on-surface-variant dark:text-dark-on-surface-variant mt-1.5 max-w-md leading-relaxed">
              Open a PDF from your computer to edit text, annotate, reorder pages, watermark, or sign locally in your browser with zero server uploads.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
            <label className="ultron-glow-cta inline-flex items-center gap-2 px-5 py-2.5 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-xs font-medium cursor-pointer hover:opacity-90 transition-opacity">
              <Upload className="w-4 h-4" />
              <span>Upload PDF</span>
              <input
                ref={openPdfInputRef}
                type="file"
                accept=".pdf,application/pdf"
                className="sr-only"
                onChange={handleOpenPdfFile}
              />
            </label>
            <button
              type="button"
              onClick={handleStartBlankPdf}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary font-label text-xs font-medium cursor-pointer transition-colors"
            >
              <FilePlus2 className="w-4 h-4" />
              <span>Create Blank PDF</span>
            </button>
          </div>
          <p className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant pt-1">
            Browser-side pdf-lib engine · Your files stay on your device
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 w-full max-w-[1680px] mx-auto px-3 sm:px-5 xl:px-7 py-4 sm:py-6 flex flex-col gap-4 sm:gap-5">
      {/* Studio Header & Action Bar */}
      <section className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-3 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/80 dark:border-dark-outline-variant rounded-2xl px-4 sm:px-5 py-4 shadow-sm">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant text-light-error dark:text-dark-error flex items-center justify-center shrink-0">
            <FileText className="w-[18px] h-[18px]" aria-hidden="true" />
          </div>
          <div className="flex flex-col min-w-0">
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="ultron-title-glow font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface truncate">
                {documentName}
              </h1>
              <span className={`font-mono text-xs font-medium ${statusColorClass}`}>
                {statusBadge}
              </span>
              {protection.passwordEnabled && (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-light-primary dark:text-dark-primary">
                  <Lock className="w-3 h-3" />
                  AES-256 Lock
                </span>
              )}
            </div>
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              {pages.length} {pages.length === 1 ? 'page' : 'pages'} · {documentSize} · Browser-side (pdf-lib) · No server upload
            </span>
          </div>
        </div>

        {/* Open File, Undo/Redo, Zoom, & Export Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container text-light-on-surface dark:text-dark-on-surface hover:border-light-primary dark:hover:border-dark-primary font-label text-xs font-medium cursor-pointer transition-colors duration-150 whitespace-nowrap shrink-0">
            <Upload className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Open PDF</span>
            <input
              ref={openPdfInputRef}
              type="file"
              accept=".pdf,application/pdf"
              multiple
              className="sr-only"
              onChange={handleOpenPdfFile}
            />
          </label>

          <button
            type="button"
            onClick={() => setShowDeleteDocConfirm(true)}
            aria-label="Delete uploaded document"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-light-error/40 text-light-error dark:text-dark-error hover:bg-light-error-container/40 dark:hover:bg-dark-error-container/40 font-label text-xs font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Trash2 className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Delete</span>
          </button>

          <input
            ref={mergePdfInputRef}
            type="file"
            accept=".pdf,application/pdf"
            multiple
            className="sr-only"
            onChange={handleMergePdfFile}
          />
          <input
            ref={imageInputRef}
            type="file"
            accept="image/png,image/jpeg,.png,.jpg,.jpeg"
            className="sr-only"
            onChange={handleAddImage}
          />

          {/* Undo / Redo */}
          <div className="flex items-center rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container p-0.5">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoStack.length === 0}
              aria-label="Undo last action"
              className={`inline-flex items-center justify-center w-8 h-8 rounded transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                undoStack.length === 0
                  ? 'text-light-on-surface-variant dark:text-dark-on-surface-variant opacity-40 cursor-not-allowed'
                  : 'text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-lowest dark:hover:bg-dark-surface-container-high cursor-pointer'
              }`}
            >
              <Undo2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              aria-label="Redo action"
              className={`inline-flex items-center justify-center w-8 h-8 rounded transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary ${
                redoStack.length === 0
                  ? 'text-light-on-surface-variant dark:text-dark-on-surface-variant opacity-40 cursor-not-allowed'
                  : 'text-light-on-surface dark:text-dark-on-surface hover:bg-light-surface-container-lowest dark:hover:bg-dark-surface-container-high cursor-pointer'
              }`}
            >
              <Redo2 className="w-4 h-4" />
            </button>
          </div>

          {/* Zoom Controls */}
          <div className="flex items-center gap-1 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container px-1.5 py-0.5">
            <button
              type="button"
              onClick={() => updateZoom(zoom - 10)}
              aria-label="Zoom out"
              className="inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono text-xs font-medium text-light-on-surface dark:text-dark-on-surface px-1.5 tabular-nums">
              {zoom}%
            </span>
            <button
              type="button"
              onClick={() => updateZoom(zoom + 10)}
              aria-label="Zoom in"
              className="inline-flex items-center justify-center w-7 h-7 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Export PDF CTA */}
          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExporting || sourcePreviewLimited}
            className="ultron-glow-cta inline-flex items-center justify-center gap-2 px-4 py-2 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-opacity duration-150 cursor-pointer disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span className="font-label text-xs font-medium">
              {isExporting ? 'Exporting...' : 'Export PDF'}
            </span>
          </button>
        </div>
      </section>

      {/* PDF Editor Tabbed Ribbon */}
      <section
        aria-label="PDF editor ribbon"
        className="bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/80 dark:border-dark-outline-variant rounded-2xl overflow-hidden shadow-sm"
      >
        {/* Ribbon Tab Strip */}
        <div
          className="flex items-center gap-1 px-3 pt-2 border-b border-light-outline-variant dark:border-dark-outline-variant overflow-x-auto"
          role="tablist"
          aria-label="PDF ribbon tabs"
        >
          {(['home', 'annotate', 'organize', 'protect', 'view'] as RibbonTab[]).map((tab) => {
            const active = activeTab === tab;
            const label = tab.charAt(0).toUpperCase() + tab.slice(1);
            return (
              <button
                key={tab}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab)}
                className={`px-3 py-1.5 rounded-t border-b-2 font-label text-xs font-medium whitespace-nowrap cursor-pointer transition-colors duration-150 ${
                  active
                    ? 'border-light-primary dark:border-dark-primary text-light-primary dark:text-dark-on-surface'
                    : 'border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Ribbon Panels */}
        <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-2">
          {activeTab === 'home' && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => selectTool('select')}
                aria-pressed={activeTool === 'select'}
                className={ribbonToolBtnClass(activeTool === 'select')}
              >
                <MousePointer2 className="w-3.5 h-3.5" />
                <span>Select</span>
              </button>
              <button
                type="button"
                onClick={handleAddText}
                aria-pressed={activeTool === 'text'}
                className={ribbonToolBtnClass(activeTool === 'text')}
              >
                <Type className="w-3.5 h-3.5" />
                <span>Add text</span>
              </button>
              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                className={ribbonToolBtnClass(false)}
              >
                <ImageIcon className="w-3.5 h-3.5" />
                <span>Add image</span>
              </button>
              <button
                type="button"
                onClick={handleAddLink}
                className={ribbonToolBtnClass(false)}
              >
                <Link2 className="w-3.5 h-3.5" />
                <span>Add link</span>
              </button>
              <button
                type="button"
                onClick={handleRotatePage}
                className={ribbonToolBtnClass(false)}
              >
                <RotateCw className="w-3.5 h-3.5" />
                <span>Rotate</span>
              </button>
            </div>
          )}

          {activeTab === 'annotate' && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={handleAddHighlight}
                aria-pressed={activeTool === 'highlight'}
                className={ribbonToolBtnClass(activeTool === 'highlight')}
              >
                <Highlighter className="w-3.5 h-3.5" />
                <span>Highlight</span>
              </button>
              <button
                type="button"
                onClick={handleAddStrikeout}
                className={ribbonToolBtnClass(false)}
              >
                <Strikethrough className="w-3.5 h-3.5" />
                <span>Strikeout</span>
              </button>
              <button
                type="button"
                onClick={() => selectTool('draw')}
                aria-pressed={activeTool === 'draw'}
                className={ribbonToolBtnClass(activeTool === 'draw')}
              >
                <PenTool className="w-3.5 h-3.5" />
                <span>Draw</span>
              </button>
              <button
                type="button"
                onClick={handleAddNote}
                className={ribbonToolBtnClass(false)}
              >
                <StickyNote className="w-3.5 h-3.5" />
                <span>Sticky Note</span>
              </button>
              <button
                type="button"
                onClick={() => setSignatureModalOpen(true)}
                className={ribbonToolBtnClass(false)}
              >
                <Signature className="w-3.5 h-3.5" />
                <span>Signature</span>
              </button>
              <button
                type="button"
                onClick={handleAddCheckbox}
                className={ribbonToolBtnClass(false)}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                <span>Form Field</span>
              </button>
            </div>
          )}

          {activeTab === 'organize' && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={handleInsertPage}
                className={ribbonToolBtnClass(false)}
              >
                <FilePlus2 className="w-3.5 h-3.5" />
                <span>Insert page</span>
              </button>
              <button
                type="button"
                onClick={handleDuplicatePage}
                className={ribbonToolBtnClass(false)}
              >
                <Copy className="w-3.5 h-3.5" />
                <span>Duplicate</span>
              </button>
              <button
                type="button"
                onClick={() => handleMovePage(-1)}
                disabled={safeActiveIdx <= 0}
                className={`${ribbonToolBtnClass(false)} ${safeActiveIdx <= 0 ? 'opacity-40 cursor-not-allowed' : ''}`}
              >
                <ArrowUp className="w-3.5 h-3.5" />
                <span>Move Up</span>
              </button>
              <button
                type="button"
                onClick={() => handleMovePage(1)}
                disabled={safeActiveIdx >= pages.length - 1}
                className={`${ribbonToolBtnClass(false)} ${safeActiveIdx >= pages.length - 1 ? 'opacity-40 cursor-not-allowed' : ''}`}
              >
                <ArrowDown className="w-3.5 h-3.5" />
                <span>Move Down</span>
              </button>
              <button
                type="button"
                onClick={() => mergePdfInputRef.current?.click()}
                className={ribbonToolBtnClass(false)}
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>Merge PDF</span>
              </button>
              <button
                type="button"
                onClick={() => openPdfInputRef.current?.click()}
                className={ribbonToolBtnClass(false)}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Import PDF</span>
              </button>
              <button
                type="button"
                onClick={() => handleExtractPage('split')}
                className={ribbonToolBtnClass(false)}
              >
                <SplitSquareHorizontal className="w-3.5 h-3.5" />
                <span>Split</span>
              </button>
              <button
                type="button"
                onClick={() => handleExtractPage('extract')}
                className={ribbonToolBtnClass(false)}
              >
                <Scissors className="w-3.5 h-3.5" />
                <span>Extract</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  if (pages.length <= 1) {
                    setRibbonNote('Cannot delete the only remaining page');
                    return;
                  }
                  setShowDeleteConfirm(true);
                }}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded text-light-error dark:text-dark-error hover:bg-light-surface-container dark:hover:bg-dark-surface-container font-label text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete page</span>
              </button>
            </div>
          )}

          {activeTab === 'protect' && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                disabled
                aria-disabled="true"
                title="Secure redaction is unavailable. A visual cover is not sufficient to remove sensitive PDF content."
                className={`${ribbonToolBtnClass(false)} opacity-50 cursor-not-allowed`}
              >
                <span>Secure redaction unavailable</span>
              </button>
              <button
                type="button"
                onClick={handleToggleWatermark}
                className={ribbonToolBtnClass(currentPage.watermark)}
              >
                <Stamp className="w-3.5 h-3.5" />
                <span>Watermark</span>
              </button>
              <button
                type="button"
                disabled
                aria-disabled="true"
                title="Password encryption is not implemented by the current browser PDF export engine."
                className={`${ribbonToolBtnClass(false)} opacity-50 cursor-not-allowed`}
              >
                <Lock className="w-3.5 h-3.5" />
                <span>Password protection unavailable</span>
              </button>
            </div>
          )}

          {activeTab === 'view' && (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setRibbonNote('Viewing document in Continuous Scroll mode')}
                className={ribbonToolBtnClass(true)}
              >
                Continuous Scroll
              </button>
              <button
                type="button"
                onClick={() => updateZoom(100)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface font-label text-xs font-medium cursor-pointer whitespace-nowrap shrink-0"
              >
                Reset Zoom
              </button>
            </div>
          )}

          <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
            {ribbonNote}
          </span>
        </div>
      </section>

      {mergeQueue.length > 0 && (
        <section aria-label="PDF merge queue" className="rounded-2xl border border-light-primary/40 dark:border-dark-primary/40 bg-light-surface-container-lowest dark:bg-dark-surface-container-low p-4 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface">Build merged PDF preview</h2>
              <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant">Select one or more PDFs. Arrange source order here, then reorder individual pages in the preview.</p>
            </div>
            <button type="button" onClick={() => mergePdfInputRef.current?.click()} className={ribbonToolBtnClass(false)}>
              <Plus className="w-3.5 h-3.5" /> Add PDFs
            </button>
          </div>
          <ol className="flex flex-col gap-2">
            {mergeQueue.map((file, index) => (
              <li key={`${file.name}-${file.size}-${file.lastModified}`} className="flex items-center gap-2 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant p-2">
                <span className="w-7 h-7 shrink-0 rounded-md bg-light-surface-container dark:bg-dark-surface-container flex items-center justify-center font-mono text-xs">{index + 1}</span>
                <FileText className="w-4 h-4 shrink-0 text-light-primary dark:text-dark-primary" />
                <span className="min-w-0 flex-1 truncate text-xs text-light-on-surface dark:text-dark-on-surface" title={file.name}>{file.name}</span>
                <span className="font-mono text-[10px] text-light-on-surface-variant dark:text-dark-on-surface-variant">{Math.max(1, Math.round(file.size / 1024))} KB</span>
                <button type="button" disabled={index === 0} onClick={() => moveMergeQueueItem(index, -1)} aria-label={`Move ${file.name} up`} className="p-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-30"><ArrowUp className="w-3.5 h-3.5" /></button>
                <button type="button" disabled={index === mergeQueue.length - 1} onClick={() => moveMergeQueueItem(index, 1)} aria-label={`Move ${file.name} down`} className="p-1.5 rounded hover:bg-light-surface-container dark:hover:bg-dark-surface-container disabled:opacity-30"><ArrowDown className="w-3.5 h-3.5" /></button>
                <button type="button" onClick={() => setMergeQueue((previous) => previous.filter((_, itemIndex) => itemIndex !== index))} aria-label={`Remove ${file.name}`} className="p-1.5 rounded text-light-error dark:text-dark-error hover:bg-light-surface-container dark:hover:bg-dark-surface-container"><X className="w-3.5 h-3.5" /></button>
              </li>
            ))}
          </ol>
          <div className="flex flex-wrap justify-end gap-2">
            <button type="button" onClick={() => setMergeQueue([])} className={ribbonToolBtnClass(false)}>Clear selection</button>
            <button type="button" onClick={handleBuildMergedPreview} disabled={isExporting || mergeQueue.length === 0} className="inline-flex items-center gap-2 rounded-lg bg-light-primary dark:bg-dark-primary px-4 py-2 text-xs font-semibold text-white disabled:opacity-50">
              <GitMerge className="w-4 h-4" /> {isExporting ? 'Building preview…' : 'Build merged preview'}
            </button>
          </div>
          <p className="text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">After preview loads, use Organize → Move Up / Move Down on each page thumbnail. Export PDF applies the new page order.</p>
        </section>
      )}

      {/* Live Scrollable 3-Pane PDF Editor */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 xl:gap-4 items-start">
        {/* Left Rail: Live Scrollable Page Thumbnails */}
        <aside
          aria-label="Page thumbnails"
          className="xl:col-span-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/80 dark:border-dark-outline-variant rounded-2xl p-3 flex xl:flex-col gap-2.5 overflow-x-auto xl:overflow-y-auto xl:max-h-[calc(100vh-330px)] xl:min-h-[520px] shadow-sm"
        >
          <div className="hidden xl:flex items-center justify-between pb-1.5 border-b border-light-outline-variant dark:border-dark-outline-variant shrink-0">
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tracking-wider">
              Pages
            </span>
            <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              1–{pages.length}
            </span>
          </div>

          <div className="flex xl:flex-col gap-2.5">
            {pages.map((pg, idx) => {
              const isActive = idx === safeActiveIdx;
              return (
                <button
                  key={pg.id}
                  type="button"
                  onClick={() => scrollToPage(idx)}
                  className={`shrink-0 xl:w-full text-left rounded-lg p-2 flex flex-col gap-1.5 transition-colors duration-150 cursor-pointer ${
                    isActive
                      ? 'border-2 border-light-primary dark:border-dark-primary bg-light-surface-container-low dark:bg-dark-surface-container-high'
                      : 'border border-light-outline-variant dark:border-dark-outline-variant hover:border-light-primary dark:hover:border-dark-primary'
                  }`}
                >
                  {pg.renderedImage && (
                    <div className="w-24 xl:w-full rounded overflow-hidden border border-light-outline-variant bg-white">
                      <img
                        src={pg.renderedImage}
                        alt={`Page ${idx + 1} preview`}
                        className="w-full h-auto block"
                        style={{
                          transform: pg.rot ? `rotate(${pg.rot}deg)` : undefined,
                        }}
                      />
                    </div>
                  )}
                  <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
                    Page {idx + 1}
                    {pg.rot ? ` · ${pg.rot}°` : ''}
                  </span>
                  <span className="font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface truncate max-w-[140px] xl:max-w-full">
                    {pg.title}
                  </span>
                </button>
              );
            })}
          </div>
        </aside>

        {/* Center: Live Scrollable Multi-Page PDF Canvas */}
        <section
          aria-label="Scrollable PDF canvas"
          className="xl:col-span-8 bg-slate-100 dark:bg-[#0b0d14] border border-light-outline-variant/80 dark:border-dark-outline-variant rounded-2xl p-4 sm:p-6 flex flex-col items-center gap-5 xl:max-h-[calc(100vh-330px)] xl:min-h-[520px] xl:overflow-y-auto shadow-inner"
        >
          <div
            className="w-full flex flex-col items-center gap-5 transition-transform duration-150"
            style={{
              transform: `scale(${zoom / 100})`,
              transformOrigin: 'top center',
            }}
          >
            {pages.map((pg, idx) => (
              <article
                key={pg.id}
                ref={(el) => {
                  pageRefs.current[idx] = el;
                }}
                onClick={() => setActivePageIdx(idx)}
                className={`relative w-full max-w-2xl bg-white text-light-on-surface rounded-lg shadow-e2 border overflow-hidden flex flex-col transition-all duration-150 ${
                  pg.renderedImage ? 'p-0' : 'p-6 sm:p-8 gap-4'
                } ${
                  idx === safeActiveIdx
                    ? 'border-light-primary/70 dark:border-dark-primary/70'
                    : 'border-light-outline-variant'
                }`}
                style={{
                  transform: pg.rot ? `rotate(${pg.rot}deg)` : undefined,
                }}
              >
                {/* Page Header for blank authored pages only */}
                {!pg.renderedImage && (
                  <div className="flex items-center justify-between border-b border-light-outline-variant pb-2 font-mono text-[11px] text-light-on-surface-variant tabular-nums">
                    <span>
                      PDF · Page {idx + 1} of {pages.length}
                    </span>
                    <span>A4 Portrait</span>
                  </div>
                )}

                {/* Original Rendered PDF Page (preserves 100% of text, colors, fonts & layout) */}
                {pg.renderedImage && (
                  <img
                    src={pg.renderedImage}
                    alt={`Page ${idx + 1}`}
                    className="w-full h-auto block select-none"
                    draggable={false}
                  />
                )}

                {/* Optional Watermark */}
                {pg.watermark && (
                  <div
                    className={`font-mono text-[11px] tracking-wider px-2.5 py-1 rounded bg-white/85 border border-light-outline-variant text-light-on-surface-variant ${
                      pg.renderedImage ? 'absolute top-3 right-3 z-20' : 'self-end'
                    }`}
                  >
                    CONFIDENTIAL
                  </div>
                )}

                {/* Freehand Drawing Overlay + Editable Blocks / Annotations */}
                <div
                  className={
                    pg.renderedImage
                      ? `absolute inset-0 flex flex-col justify-end gap-2 p-4 ${
                          pg.blocks.length === 0 && activeTool !== 'draw'
                            ? 'pointer-events-none'
                            : 'pointer-events-auto'
                        }`
                      : 'relative flex flex-col gap-4 min-h-[340px]'
                  }
                >
                  {(pg.drawings.length > 0 || activeTool === 'draw') && (
                    <svg
                      onPointerDown={(e) => handleCanvasPointerDown(idx, e)}
                      onPointerMove={(e) => handleCanvasPointerMove(idx, e)}
                      onPointerUp={handleCanvasPointerUp}
                      onPointerLeave={handleCanvasPointerUp}
                      className={`absolute inset-0 w-full h-full z-10 ${
                        activeTool === 'draw' ? 'cursor-crosshair pointer-events-auto' : 'pointer-events-none'
                      }`}
                    >
                      {pg.drawings.map((stroke) => (
                        <polyline
                          key={stroke.id}
                          fill="none"
                          stroke={stroke.color}
                          strokeWidth={stroke.width}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={stroke.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                        />
                      ))}
                      {activeStroke && activeStroke.pageIdx === idx && (
                        <polyline
                          fill="none"
                          stroke={activeStroke.stroke.color}
                          strokeWidth={activeStroke.stroke.width}
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={activeStroke.stroke.points.map((pt) => `${pt.x},${pt.y}`).join(' ')}
                        />
                      )}
                    </svg>
                  )}

                  {pg.blocks.map((block) => (
                    <div key={block.id} className="group relative">
                      {block.kind === 'heading' && (
                        <h2
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => setActivePageIdx(idx)}
                          onBlur={(e) =>
                            updateBlockText(idx, block.id, e.currentTarget.textContent || '')
                          }
                          className="font-headline text-xl font-semibold text-light-on-surface tracking-tight focus:outline-none rounded focus:ring-1 focus:ring-light-primary/40"
                        >
                          {block.text}
                        </h2>
                      )}

                      {block.kind === 'paragraph' && (
                        <p
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => setActivePageIdx(idx)}
                          onBlur={(e) =>
                            updateBlockText(idx, block.id, e.currentTarget.textContent || '')
                          }
                          className="font-body text-sm text-light-on-surface-variant leading-relaxed focus:outline-none rounded focus:ring-1 focus:ring-light-primary/40"
                        >
                          {block.text}
                        </p>
                      )}

                      {block.kind === 'metrics' && block.metrics && (
                        <div className="grid grid-cols-3 gap-3 pt-2">
                          {block.metrics.map((metric) => (
                            <div
                              key={metric.label}
                              className="rounded bg-light-surface-container-low border border-light-outline-variant p-3"
                            >
                              <p className="font-mono text-[11px] text-light-on-surface-variant">
                                {metric.label}
                              </p>
                              <p className="font-headline text-base font-semibold text-light-on-surface tabular-nums mt-0.5">
                                {metric.value}
                              </p>
                            </div>
                          ))}
                        </div>
                      )}

                      {block.kind === 'textbox' && (
                        <p
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => setActivePageIdx(idx)}
                          onBlur={(e) =>
                            updateBlockText(idx, block.id, e.currentTarget.textContent || '')
                          }
                          className="font-body text-sm text-light-on-surface border border-dashed border-light-primary rounded p-2.5 focus:outline-none"
                        >
                          {block.text}
                        </p>
                      )}

                      {block.kind === 'image' && (
                        <figure className="max-w-full rounded-lg border border-light-outline-variant bg-light-surface-container-low p-2">
                          {block.imageData ? (
                            <img
                              src={block.imageData}
                              alt={block.text || 'Inserted document image'}
                              className="block max-h-64 max-w-full object-contain rounded"
                            />
                          ) : (
                            <div className="flex items-center gap-3 p-2">
                              <ImageIcon className="w-5 h-5 text-light-primary shrink-0" />
                              <span className="font-mono text-[11px] text-light-on-surface-variant">
                                Image data unavailable — remove and insert the image again.
                              </span>
                            </div>
                          )}
                          <figcaption className="mt-1 truncate px-1 font-mono text-[10px] text-light-on-surface-variant">
                            {block.text}
                          </figcaption>
                        </figure>
                      )}

                      {block.kind === 'link' && (
                        <p
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => setActivePageIdx(idx)}
                          onBlur={(e) =>
                            updateBlockText(idx, block.id, e.currentTarget.textContent || '')
                          }
                          className="font-body text-sm text-light-primary underline focus:outline-none"
                        >
                          {block.text}
                        </p>
                      )}

                      {block.kind === 'highlight' && (
                        <p
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => setActivePageIdx(idx)}
                          onBlur={(e) =>
                            updateBlockText(idx, block.id, e.currentTarget.textContent || '')
                          }
                          className="font-body text-sm text-light-on-surface bg-amber-200/75 rounded px-2.5 py-1.5 focus:outline-none"
                        >
                          {block.text}
                        </p>
                      )}

                      {block.kind === 'strikeout' && (
                        <p
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => setActivePageIdx(idx)}
                          onBlur={(e) =>
                            updateBlockText(idx, block.id, e.currentTarget.textContent || '')
                          }
                          className="font-body text-sm text-light-on-surface-variant line-through focus:outline-none"
                        >
                          {block.text}
                        </p>
                      )}

                      {block.kind === 'note' && (
                        <div
                          contentEditable
                          suppressContentEditableWarning
                          onFocus={() => setActivePageIdx(idx)}
                          onBlur={(e) =>
                            updateBlockText(idx, block.id, e.currentTarget.textContent || '')
                          }
                          className="rounded bg-light-surface-container-low border border-light-primary/35 p-2.5 font-body text-sm text-light-on-surface focus:outline-none"
                        >
                          {block.text}
                        </div>
                      )}

                      {block.kind === 'checkbox' && (
                        <button
                          type="button"
                          onClick={() => toggleCheckboxBlock(idx, block.id)}
                          className="w-full flex items-center gap-2.5 border border-light-outline-variant rounded px-3 py-2 bg-light-surface-container-low text-left cursor-pointer hover:border-light-primary transition-colors"
                        >
                          <span
                            className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ${
                              block.checked
                                ? 'bg-light-primary border-light-primary text-white'
                                : 'border-light-primary bg-white'
                            }`}
                          >
                            {block.checked && <Check className="w-3 h-3" />}
                          </span>
                          <span className="font-label text-xs font-medium text-light-on-surface">
                            {block.text}
                          </span>
                        </button>
                      )}

                      {block.kind === 'signature' && (
                        <div className="inline-flex flex-col border-b-2 border-light-on-surface px-3 py-1.5 mt-1">
                          <span className="font-headline text-sm italic font-semibold text-light-on-surface">
                            {block.text}
                          </span>
                          {block.meta && (
                            <span className="font-mono text-[11px] text-light-on-surface-variant">
                              {block.meta}
                            </span>
                          )}
                        </div>
                      )}

                      {block.kind === 'redact' && (
                        <div
                          className="rounded bg-slate-950 text-slate-950 select-none px-3 py-1.5 font-mono text-xs max-w-md"
                          aria-label="Redacted content block"
                        >
                          {block.text}
                        </div>
                      )}

                      {/* Subtle delete action for added annotations */}
                      {block.kind !== 'heading' &&
                        block.kind !== 'paragraph' &&
                        block.kind !== 'metrics' && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              removeBlock(idx, block.id);
                            }}
                            aria-label="Remove element"
                            className="absolute -top-2 -right-2 opacity-0 group-hover:opacity-100 transition-opacity w-5 h-5 rounded-full bg-light-surface-container-highest border border-light-outline-variant text-light-on-surface-variant hover:text-light-error flex items-center justify-center cursor-pointer"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                    </div>
                  ))}
                </div>
              </article>
            ))}
          </div>
        </section>

        {/* Right Rail: Ultron-style Studio Inspector */}
        <aside
          aria-label="Document properties"
          className="xl:col-span-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/80 dark:border-dark-outline-variant rounded-2xl p-3 sm:p-4 flex flex-col gap-4 xl:max-h-[calc(100vh-330px)] xl:overflow-y-auto shadow-sm"
        >
          <div className="flex flex-col gap-1">
            <span className="font-mono text-[11px] text-light-primary dark:text-dark-primary tracking-wider">
              Page {safeActiveIdx + 1} Inspector
            </span>
            <h2 className="font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
              Active Tool: {TOOL_LABELS[activeTool]}
            </h2>
            <p className="font-mono text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
              A4 · 210 × 297 mm · {currentPage?.rot ?? 0}°
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              <span className="font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
                Flatten annotations
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={protection.flattenAnnotations}
                onClick={() =>
                  setProtection((prev) => ({
                    ...prev,
                    flattenAnnotations: !prev.flattenAnnotations,
                  }))
                }
                className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  protection.flattenAnnotations
                    ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container'
                    : 'bg-light-surface-container-high dark:bg-dark-surface-container-high text-transparent border border-light-outline-variant dark:border-dark-outline'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center justify-between px-3 py-2 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant">
              <span className="font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
                Preserve bookmarks
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={protection.preserveBookmarks}
                onClick={() =>
                  setProtection((prev) => ({
                    ...prev,
                    preserveBookmarks: !prev.preserveBookmarks,
                  }))
                }
                className={`w-6 h-6 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
                  protection.preserveBookmarks
                    ? 'bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container'
                    : 'bg-light-surface-container-high dark:bg-dark-surface-container-high text-transparent border border-light-outline-variant dark:border-dark-outline'
                }`}
              >
                <Check className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Processing & Storage Stack */}
          <div className="px-3 py-2.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                PDF Engine
              </span>
              <span className="font-mono text-[11px] text-light-success dark:text-dark-success">
                pdf-lib (Local)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Cloud Metadata
              </span>
              <span className="font-mono text-[11px] text-light-on-surface dark:text-dark-on-surface">
                {storageMode === 'supabase' ? 'Supabase Private' : 'Firebase Cloud'}
              </span>
            </div>
            {autosaveTimestamp && (
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                  Autosave
                </span>
                <span className="font-mono text-[11px] text-light-success dark:text-dark-success">
                  Draft saved
                </span>
              </div>
            )}
          </div>

          {/* Clear Drawings helper when strokes exist */}
          {currentPage && currentPage.drawings.length > 0 && (
            <button
              type="button"
              onClick={() => {
                const next = clonePages(pages);
                next[safeActiveIdx].drawings = [];
                commitPages(
                  next,
                  'Edited · Drawings cleared',
                  `Cleared ink strokes on Page ${safeActiveIdx + 1}`,
                );
              }}
              className="w-full px-3 py-2 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container dark:hover:bg-dark-surface-container transition-colors cursor-pointer"
            >
              Clear page drawings ({currentPage.drawings.length})
            </button>
          )}

          {/* Honest disabled control for unsupported backend OCR */}
          <div className="px-3 py-2.5 rounded-lg bg-light-surface-container-low dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant flex items-center justify-between gap-2">
            <div className="flex flex-col min-w-0">
              <span className="font-label text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant truncate">
                OCR &amp; compression
              </span>
              <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Requires isolated worker
              </span>
            </div>
            <button
              type="button"
              disabled
              className="px-2 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant font-label text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant opacity-60 cursor-not-allowed shrink-0"
            >
              Roadmap
            </button>
          </div>

          {/* Delete Page Confirmation Banner */}
          {showDeleteConfirm && (
            <div className="rounded-lg bg-light-error-container dark:bg-dark-error-container border border-light-error/40 p-3 flex flex-col gap-2">
              <span className="font-label text-xs font-medium text-light-on-error-container dark:text-dark-on-error-container">
                Delete Page {safeActiveIdx + 1}?
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleDeleteConfirm}
                  className="px-2.5 py-1 rounded bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error font-label text-[11px] font-medium cursor-pointer"
                >
                  Confirm
                </button>
                <button
                  type="button"
                  onClick={() => setShowDeleteConfirm(false)}
                  className="px-2.5 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface dark:text-dark-on-surface font-label text-[11px] font-medium cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={isExporting || sourcePreviewLimited}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-light-surface-container-high dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline hover:border-light-primary dark:hover:border-dark-primary text-light-on-surface dark:text-dark-on-surface font-label text-xs font-medium transition-colors duration-150 cursor-pointer disabled:opacity-60"
          >
            <Download className="w-4 h-4" aria-hidden="true" />
            <span>{isExporting ? 'Generating PDF...' : 'Download edited PDF'}</span>
          </button>
        </aside>
      </div>

      {/* Bottom Status Bar */}
      <footer className="flex flex-wrap items-center justify-between gap-2 bg-light-surface-container-lowest dark:bg-dark-surface-container-low border border-light-outline-variant/80 dark:border-dark-outline-variant rounded-xl px-4 py-2.5 font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tabular-nums">
        <span>
          Page {safeActiveIdx + 1} of {pages.length} · pdf-lib Browser Engine
        </span>
        <span>No Server Upload · {zoom}%</span>
      </footer>

      {/* Signature Modal */}
      {signatureModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant shadow-e2 p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                Place Signature
              </h3>
              <button
                type="button"
                onClick={() => setSignatureModalOpen(false)}
                aria-label="Close dialog"
                className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex flex-col gap-1.5">
              <label className="font-label text-xs font-medium text-light-on-surface-variant dark:text-dark-on-surface-variant">
                Signer name
              </label>
              <input
                type="text"
                value={signatureName}
                onChange={(e) => setSignatureName(e.target.value)}
                placeholder="Authorized Signatory"
                className="w-full rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-high px-3 py-2 text-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
              />
            </div>
            <div className="rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-lowest px-4 py-3">
              <span className="font-headline text-lg italic font-semibold text-light-on-surface dark:text-dark-on-surface">
                /s/ {signatureName.trim() || 'Authorized Signatory'}
              </span>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setSignatureModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddSignatureConfirm}
                className="px-4 py-1.5 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer"
              >
                Insert Signature
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Password Lock Modal */}
      {passwordModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant shadow-e2 p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                Password Lock
              </h3>
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                aria-label="Close dialog"
                className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
              Configure a local password requirement flag for this document session.
            </p>
            <input
              type="password"
              value={passwordInput}
              onChange={(e) => setPasswordInput(e.target.value)}
              placeholder="Enter document password"
              className="w-full rounded-lg border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-high px-3 py-2 text-sm text-light-on-surface dark:text-dark-on-surface focus:outline-none focus:border-light-primary dark:focus:border-dark-primary"
            />
            <div className="flex items-center justify-end gap-2">
              {protection.passwordEnabled && (
                <button
                  type="button"
                  onClick={() => {
                    setProtection((prev) => ({
                      ...prev,
                      passwordEnabled: false,
                      passwordHint: '',
                    }));
                    setPasswordInput('');
                    setStatusBadge('Edited · Password removed');
                    setRibbonNote('Password lock disabled for this PDF');
                    setPasswordModalOpen(false);
                  }}
                  className="mr-auto px-3 py-1.5 rounded-lg text-xs font-medium text-light-error dark:text-dark-error cursor-pointer"
                >
                  Remove lock
                </button>
              )}
              <button
                type="button"
                onClick={() => setPasswordModalOpen(false)}
                className="px-3 py-1.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setProtection((prev) => ({
                    ...prev,
                    passwordEnabled: true,
                    passwordHint: passwordInput ? 'Custom password set' : 'Session lock active',
                  }));
                  setStatusBadge('Protected · Password lock enabled');
                  setStatusTone('primary');
                  setRibbonNote('Password protection configured for this PDF');
                  setPasswordModalOpen(false);
                }}
                className="px-4 py-1.5 rounded-lg bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container text-xs font-medium cursor-pointer"
              >
                Enable Lock
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Delete Document Confirmation Modal */}
      {showDeleteDocConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-sm rounded-xl bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant shadow-e2 p-5 flex flex-col gap-4">
            <div className="flex items-center justify-between">
              <h3 className="font-headline text-base font-semibold text-light-on-surface dark:text-dark-on-surface">
                Delete Document?
              </h3>
              <button
                type="button"
                onClick={() => setShowDeleteDocConfirm(false)}
                aria-label="Close dialog"
                className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-light-on-surface-variant dark:text-dark-on-surface-variant leading-relaxed">
              This removes <span className="font-medium text-light-on-surface dark:text-dark-on-surface">{documentName}</span> from PDF Studio and clears its local workspace copy.
            </p>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowDeleteDocConfirm(false)}
                className="px-3 py-1.5 rounded-lg border border-light-outline-variant dark:border-dark-outline-variant text-xs font-medium text-light-on-surface dark:text-dark-on-surface cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowDeleteDocConfirm(false);
                  setUndoStack([]);
                  setRedoStack([]);
                  setActivePageIdx(0);
                  onDeleteActiveDocument();
                }}
                className="px-4 py-1.5 rounded-lg bg-light-error dark:bg-dark-error text-light-on-error dark:text-dark-on-error text-xs font-medium cursor-pointer"
              >
                Delete Document
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
