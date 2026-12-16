import { useEffect, useRef, useState } from 'react';
import { PdfStudio } from './components/PdfStudio';
import { SecondaryViews } from './components/SecondaryViews';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import {
  INITIAL_DOCUMENT_NAME,
  INITIAL_DOCUMENT_SIZE,
  INITIAL_PAGES,
  INITIAL_REVISIONS,
  LIBRARY_DOCUMENTS,
  clonePages,
} from './data/initialDocument';
import {
  clearAutosaveSession,
  loadAutosaveSession,
  saveAutosaveSession,
} from './lib/autosave';
import { isSupabaseConfigured } from './lib/supabase';
import {
  deleteWorkspaceDocument,
  fetchWorkspaceDocuments,
  fetchWorkspaceJobs,
  formatBytes,
  logWorkspaceJob,
  upsertWorkspaceDocument,
  type ApiJobRecord,
} from './lib/workspaceApi';
import type { DocumentRecord, NavRoute, PdfPageItem, RevisionEntry } from './types/paperpilot';

export default function App() {
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('paperpilot-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  const [activeRoute, setActiveRoute] = useState<NavRoute>('pdf-studio');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [documentName, setDocumentName] = useState(INITIAL_DOCUMENT_NAME);
  const [documentSize, setDocumentSize] = useState(INITIAL_DOCUMENT_SIZE);
  const [pages, setPages] = useState<PdfPageItem[]>(() => clonePages(INITIAL_PAGES));
  const [revisions, setRevisions] = useState<RevisionEntry[]>(INITIAL_REVISIONS);
  const [libraryDocs, setLibraryDocs] = useState<DocumentRecord[]>(LIBRARY_DOCUMENTS);
  const [recentJobs, setRecentJobs] = useState<ApiJobRecord[]>([]);
  const [autosaveTimestamp, setAutosaveTimestamp] = useState<number | null>(null);
  const [storageMode, setStorageMode] = useState<'supabase' | 'browser-first-local'>(
    isSupabaseConfigured ? 'supabase' : 'browser-first-local',
  );
  const hydratedRef = useRef(false);

  // Sync theme class
  useEffect(() => {
    const html = document.documentElement;
    if (theme === 'dark') {
      html.classList.add('dark');
    } else {
      html.classList.remove('dark');
    }
    try {
      localStorage.setItem('paperpilot-theme', theme);
    } catch {
      // ignore storage errors
    }
  }, [theme]);

  const refreshBackendState = () => {
    fetchWorkspaceDocuments().then((docs) => {
      if (!docs || docs.length === 0) return;
      const mapped: DocumentRecord[] = docs.map((d) => {
        const ext = d.name.split('.').pop()?.toUpperCase();
        const kind: DocumentRecord['kind'] =
          ext === 'DOCX' || ext === 'PPTX' || ext === 'PNG' ? ext : 'PDF';
        return {
          id: d.id,
          name: d.name,
          kind,
          pages: d.page_count || 1,
          size: formatBytes(d.size_bytes),
          updatedAt: new Date(d.updated_at).toLocaleTimeString([], {
            hour: '2-digit',
            minute: '2-digit',
          }),
          status: d.status === 'ready' ? 'Ready' : d.status,
        };
      });
      // Merge server records ahead of sample records (deduped by name)
      setLibraryDocs(() => {
        const seen = new Set(mapped.map((m) => m.name));
        return [...mapped, ...LIBRARY_DOCUMENTS.filter((s) => !seen.has(s.name))];
      });
    });

    fetchWorkspaceJobs().then((jobs) => {
      if (jobs) setRecentJobs(jobs);
    });
  };

  // Restore IndexedDB autosave session + check backend health on mount
  useEffect(() => {
    let active = true;
    loadAutosaveSession().then((session) => {
      if (!active) return;
      if (session) {
        setDocumentName(session.documentName);
        setDocumentSize(session.documentSize);
        setPages(session.pages);
        if (session.revisions?.length) setRevisions(session.revisions);
        setAutosaveTimestamp(session.timestamp);
      }
      hydratedRef.current = true;
    });

    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!active || !data) return;
        if (data.storageMode === 'supabase') {
          setStorageMode('supabase');
        }
      })
      .catch(() => {
        // Ignore offline/static preview environments without backend
      });

    refreshBackendState();

    return () => {
      active = false;
    };
  }, []);

  // Debounced autosave to IndexedDB + localStorage metadata
  useEffect(() => {
    if (!hydratedRef.current) return;
    const timer = window.setTimeout(() => {
      saveAutosaveSession({
        activeRoute,
        documentName,
        documentSize,
        pages,
        revisions,
      }).then((ts) => setAutosaveTimestamp(ts));
    }, 450);

    return () => window.clearTimeout(timer);
  }, [activeRoute, documentName, documentSize, pages, revisions]);

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleRecordRevision = (label: string, pageCount: number, toolOverride?: string) => {
    setRevisions((prev) => {
      const nextVer = prev.length + 1;
      const now = new Date();
      const timeStr = now.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      return [
        {
          id: `rev-${Date.now()}`,
          version: `v${nextVer}`,
          label,
          timestamp: `Today · ${timeStr}`,
          author: 'Alex Kim',
          pageCount,
        },
        ...prev,
      ];
    });

    const lower = label.toLowerCase();
    const inferredTool =
      toolOverride ??
      (lower.includes('export')
        ? 'export-pdf'
        : lower.includes('image')
          ? 'image-to-pdf'
          : lower.includes('draft')
            ? 'word-to-pdf'
            : 'open-pdf');

    logWorkspaceJob({
      tool: inferredTool,
      status: 'succeeded',
      input_metadata: { documentName, pageCount },
      output_metadata: { storageMode, label },
    }).then(() => refreshBackendState());
  };

  const handleOpenDocumentInStudio = (name: string, size: string) => {
    setDocumentName(name);
    setDocumentSize(size);
    upsertWorkspaceDocument({
      name,
      page_count: pages.length,
      size_bytes: Math.max(1024, Math.round(parseFloat(size) * 1024) || 1024),
      status: 'ready',
    }).then(() => refreshBackendState());
  };

  const handleDeleteDocument = async (id: string) => {
    await deleteWorkspaceDocument(id);
    setLibraryDocs((prev) => prev.filter((doc) => doc.id !== id));
  };

  const handleSendDraftToPdfStudio = (title: string, bodyLines: string[]) => {
    const cleanTitle = title.trim() || 'Executive_Memo';
    const filename = `${cleanTitle.replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
    const newPage: PdfPageItem = {
      id: `word-page-${Date.now()}`,
      title: cleanTitle,
      rot: 0,
      watermark: false,
      drawings: [],
      blocks: [
        {
          id: `w-h-${Date.now()}`,
          kind: 'heading',
          text: cleanTitle,
        },
        ...bodyLines
          .filter((line) => line.trim().length > 0)
          .map((line, idx) => ({
            id: `w-p-${Date.now()}-${idx}`,
            kind: 'paragraph' as const,
            text: line.trim(),
          })),
      ],
    };
    setDocumentName(filename);
    setDocumentSize('12 KB');
    setPages([newPage]);
    handleRecordRevision(`Converted draft "${cleanTitle}" to PDF Studio`, 1, 'word-to-pdf');
    upsertWorkspaceDocument({
      name: filename,
      page_count: 1,
      size_bytes: 12_288,
      status: 'ready',
    }).then(() => refreshBackendState());
    setActiveRoute('pdf-studio');
  };

  const handleClearLocalWorkspace = async () => {
    await clearAutosaveSession();
    setDocumentName(INITIAL_DOCUMENT_NAME);
    setDocumentSize(INITIAL_DOCUMENT_SIZE);
    setPages(clonePages(INITIAL_PAGES));
    setRevisions(INITIAL_REVISIONS);
    setAutosaveTimestamp(null);
  };

  return (
    <div className="relative min-h-screen flex bg-light-surface dark:bg-dark-surface text-light-on-surface dark:text-dark-on-surface">
      <div className="ultron-starfield" aria-hidden="true" />

      <Sidebar
        activeRoute={activeRoute}
        isOpenMobile={mobileMenuOpen}
        onNavigate={setActiveRoute}
        onCloseMobile={() => setMobileMenuOpen(false)}
      />

      <div className="relative z-10 flex-1 flex flex-col min-w-0">
        <TopBar
          activeRoute={activeRoute}
          theme={theme}
          searchQuery={searchQuery}
          onSearchChange={setSearchQuery}
          onToggleTheme={handleToggleTheme}
          onOpenMobileMenu={() => setMobileMenuOpen(true)}
          onNavigate={setActiveRoute}
          documentName={documentName}
        />

        <main className="flex-1 flex flex-col min-w-0">
          {activeRoute === 'pdf-studio' ? (
            <PdfStudio
              documentName={documentName}
              documentSize={documentSize}
              pages={pages}
              storageMode={storageMode}
              autosaveTimestamp={autosaveTimestamp}
              onDocumentMetaChange={handleOpenDocumentInStudio}
              onPagesChange={(next) => setPages(next)}
              onRecordRevision={(label, count) => handleRecordRevision(label, count)}
            />
          ) : (
            <SecondaryViews
              route={activeRoute}
              documentName={documentName}
              pageCount={pages.length}
              revisions={revisions}
              libraryDocs={libraryDocs}
              recentJobs={recentJobs}
              theme={theme}
              storageMode={storageMode}
              onToggleTheme={handleToggleTheme}
              onNavigate={setActiveRoute}
              onOpenDocumentInStudio={handleOpenDocumentInStudio}
              onDeleteDocument={handleDeleteDocument}
              onSendDraftToPdfStudio={handleSendDraftToPdfStudio}
              onLogJob={(tool, label, count) => handleRecordRevision(label, count, tool)}
              onClearLocalWorkspace={handleClearLocalWorkspace}
            />
          )}
        </main>
      </div>
    </div>
  );
}
