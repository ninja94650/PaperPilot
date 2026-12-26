import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { AdminPortal } from './components/AdminPortal';
import { DashboardBento } from './components/DashboardBento';
const PdfStudio = lazy(() => import('./components/PdfStudio').then((module) => ({ default: module.PdfStudio })));
const SecondaryViews = lazy(() => import('./components/SecondaryViews').then((module) => ({ default: module.SecondaryViews })));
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
import { useAuth } from './context/AuthContext';
import {
  clearAutosaveSession,
  loadAutosaveSession,
  saveAutosaveSession,
} from './lib/autosave';
import {
  deleteCloudDocument,
  fetchCloudDocuments,
  fetchCloudJobs,
  logCloudJob,
  toggleCloudDocumentStar,
  upsertCloudDocument,
} from './lib/firebase';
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
  const { user, authReady, isNinjaAdmin } = useAuth();
  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    try {
      const saved = localStorage.getItem('paperpilot-theme');
      if (saved === 'light' || saved === 'dark') return saved;
    } catch {
      // ignore storage errors
    }
    return 'dark';
  });

  const [activeRoute, setActiveRoute] = useState<NavRoute>('dashboard');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

  const [documentName, setDocumentName] = useState(INITIAL_DOCUMENT_NAME);
  const [documentSize, setDocumentSize] = useState(INITIAL_DOCUMENT_SIZE);
  const [pages, setPages] = useState<PdfPageItem[]>(() => clonePages(INITIAL_PAGES));
  const [revisions, setRevisions] = useState<RevisionEntry[]>(INITIAL_REVISIONS);
  const [libraryDocs, setLibraryDocs] = useState<DocumentRecord[]>(LIBRARY_DOCUMENTS);
  const [recentJobs, setRecentJobs] = useState<ApiJobRecord[]>([]);
  const [autosaveTimestamp, setAutosaveTimestamp] = useState<number | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [storageMode, setStorageMode] = useState<'firebase-cloud' | 'supabase'>(
    isSupabaseConfigured ? 'supabase' : 'firebase-cloud',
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
    if (user?.uid) {
      fetchCloudDocuments(user.uid)
        .then((docs) => {
          setLibraryDocs(docs);
        })
        .catch(() => {
          // Keep current state on transient errors
        });
      fetchCloudJobs(user.uid)
        .then((jobs) => {
          setRecentJobs(jobs);
        })
        .catch(() => {
          // Keep current state on transient errors
        });
      return;
    }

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
      setLibraryDocs(() => {
        const seen = new Set(mapped.map((m) => m.name));
        return [...mapped, ...LIBRARY_DOCUMENTS.filter((s) => !seen.has(s.name))];
      });
    });

    fetchWorkspaceJobs().then((jobs) => {
      if (jobs) setRecentJobs(jobs);
    });
  };

  useEffect(() => {
    if (!authReady) return;
    refreshBackendState();
  }, [authReady, user?.uid]);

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
    const authorName = isNinjaAdmin ? 'Ninja' : user?.displayName || user?.email || 'Guest';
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
          author: authorName,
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

    if (user?.uid) {
      logCloudJob(user.uid, {
        tool: inferredTool,
        status: 'succeeded',
        label,
        documentName,
        pageCount,
      })
        .then(() => refreshBackendState())
        .catch(() => {});
    }

    logWorkspaceJob({
      tool: inferredTool,
      status: 'succeeded',
      input_metadata: { documentName, pageCount },
      output_metadata: { storageMode, label },
    }).then(() => {
      if (!user?.uid) refreshBackendState();
    });
  };

  const handleOpenDocumentInStudio = (name: string, size: string) => {
    setDocumentName(name);
    setDocumentSize(size);
    const sizeBytes = Math.max(1024, Math.round(parseFloat(size) * 1024) || 1024);
    if (user?.uid) {
      upsertCloudDocument(user.uid, {
        name,
        pageCount: pages.length,
        sizeBytes,
        status: 'Ready',
      })
        .then(() => refreshBackendState())
        .catch(() => {});
    }
    upsertWorkspaceDocument({
      name,
      page_count: pages.length,
      size_bytes: sizeBytes,
      status: 'ready',
    }).then(() => {
      if (!user?.uid) refreshBackendState();
    });
  };

  const handleDeleteDocument = async (id: string) => {
    if (user?.uid) {
      try {
        await deleteCloudDocument(user.uid, id);
      } catch {
        // Ignore if doc was only in server fallback
      }
    }
    await deleteWorkspaceDocument(id);
    setLibraryDocs((prev) => prev.filter((doc) => doc.id !== id));
  };

  const handleToggleStar = (id: string) => {
    setLibraryDocs((prev) =>
      prev.map((doc) => {
        if (doc.id !== id) return doc;
        const nextStarred = !doc.isStarred;
        if (user?.uid) {
          void toggleCloudDocumentStar(user.uid, id, nextStarred).catch(() => {});
        }
        return { ...doc, isStarred: nextStarred };
      }),
    );
  };

  const handleImportPdfPages = (name: string, size: string, importedPages: PdfPageItem[]) => {
    setDocumentName(name);
    setDocumentSize(size);
    setPages(importedPages);
    handleRecordRevision(`Imported ${name}`, importedPages.length, 'open-pdf');
    const sizeBytes = Math.max(1024, Math.round(parseFloat(size) * 1024) || 1024);
    if (user?.uid) {
      upsertCloudDocument(user.uid, {
        name,
        pageCount: importedPages.length,
        sizeBytes,
        status: 'Ready',
      })
        .then(() => refreshBackendState())
        .catch(() => {});
    }
    upsertWorkspaceDocument({
      name,
      page_count: importedPages.length,
      size_bytes: sizeBytes,
      status: 'ready',
    }).then(() => {
      if (!user?.uid) refreshBackendState();
    });
  };

  const handleSyncCloud = async () => {
    setIsSyncing(true);
    try {
      const sizeBytes = Math.max(1024, Math.round(parseFloat(documentSize) * 1024) || 1024);
      if (user?.uid && documentName) {
        await upsertCloudDocument(user.uid, {
          name: documentName,
          pageCount: pages.length,
          sizeBytes,
          status: 'Ready',
        });
      }
      if (documentName) {
        await upsertWorkspaceDocument({
          name: documentName,
          page_count: pages.length,
          size_bytes: sizeBytes,
          status: 'ready',
        });
      }
      refreshBackendState();
    } finally {
      setIsSyncing(false);
    }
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

  const handleSendSlidesToPdfStudio = (slides: { title: string; body: string }[]) => {
    const timestamp = Date.now();
    const nextPages: PdfPageItem[] = slides.map((slide, index) => ({
      id: 'presentation-page-' + timestamp + '-' + index,
      title: slide.title.trim() || 'Slide ' + (index + 1),
      rot: 0, watermark: false, drawings: [],
      blocks: [
        { id: 'presentation-heading-' + timestamp + '-' + index, kind: 'heading' as const, text: slide.title.trim() || 'Slide ' + (index + 1) },
        ...slide.body.split('\n').filter((line) => line.trim()).map((line, lineIndex) => ({
          id: 'presentation-line-' + timestamp + '-' + index + '-' + lineIndex,
          kind: 'paragraph' as const, text: line.trim(),
        })),
      ],
    }));
    setDocumentName('PaperPilot_Presentation.pdf');
    setDocumentSize('Draft');
    setPages(nextPages);
    handleRecordRevision('Transferred ' + nextPages.length + ' presentation slide(s) to PDF Studio', nextPages.length, 'presentation-to-pdf');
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
          {activeRoute === 'dashboard' ? (
            <DashboardBento
              documentName={documentName}
              pages={pages}
              libraryDocs={libraryDocs}
              storageMode={storageMode}
              onNavigate={setActiveRoute}
              onOpenDocumentInStudio={handleOpenDocumentInStudio}
              onDeleteDocument={handleDeleteDocument}
              onToggleStar={handleToggleStar}
              onImportPdfPages={handleImportPdfPages}
              onSyncCloud={handleSyncCloud}
              isSyncing={isSyncing}
            />
          ) : activeRoute === 'pdf-studio' ? (
            <Suspense fallback={<div className="flex-1 grid place-items-center text-sm text-slate-500">Loading PDF Studio…</div>}>
            <PdfStudio
              documentName={documentName}
              documentSize={documentSize}
              pages={pages}
              storageMode={storageMode}
              autosaveTimestamp={autosaveTimestamp}
              onDocumentMetaChange={handleOpenDocumentInStudio}
              onPagesChange={(next) => setPages(next)}
              onRecordRevision={(label, count) => handleRecordRevision(label, count)}
              onDeleteActiveDocument={() => {
                const match = libraryDocs.find((d) => d.name === documentName);
                if (match) {
                  deleteWorkspaceDocument(match.id).catch(() => {});
                  setLibraryDocs((prev) => prev.filter((d) => d.id !== match.id));
                }
                handleClearLocalWorkspace();
              }}
            />
            </Suspense>
          ) : activeRoute === 'admin' ? (
            <AdminPortal onDocumentsChanged={refreshBackendState} />
          ) : (
            <Suspense fallback={<div className="flex-1 grid place-items-center text-sm text-slate-500">Loading Studio…</div>}>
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
              onSendSlidesToPdfStudio={handleSendSlidesToPdfStudio}
              onLogJob={(tool, label, count) => handleRecordRevision(label, count, tool)}
              onClearLocalWorkspace={handleClearLocalWorkspace}
            />
            </Suspense>
          )}
        </main>
      </div>
    </div>
  );
}
