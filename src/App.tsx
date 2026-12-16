import { useEffect, useState } from 'react';
import { PdfStudio } from './components/PdfStudio';
import { SecondaryViews } from './components/SecondaryViews';
import { Sidebar } from './components/Sidebar';
import { TopBar } from './components/TopBar';
import {
  INITIAL_DOCUMENT_NAME,
  INITIAL_DOCUMENT_SIZE,
  INITIAL_PAGES,
  INITIAL_REVISIONS,
  clonePages,
} from './data/initialDocument';
import type { NavRoute, PdfPageItem, RevisionEntry } from './types/paperpilot';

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

  const handleToggleTheme = () => {
    setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'));
  };

  const handleRecordRevision = (label: string, pageCount: number) => {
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
  };

  const handleOpenDocumentInStudio = (name: string, size: string) => {
    setDocumentName(name);
    setDocumentSize(size);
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
              onDocumentMetaChange={handleOpenDocumentInStudio}
              onPagesChange={(next) => setPages(next)}
              onRecordRevision={handleRecordRevision}
            />
          ) : (
            <SecondaryViews
              route={activeRoute}
              documentName={documentName}
              pageCount={pages.length}
              revisions={revisions}
              theme={theme}
              onToggleTheme={handleToggleTheme}
              onNavigate={setActiveRoute}
              onOpenDocumentInStudio={handleOpenDocumentInStudio}
            />
          )}
        </main>
      </div>
    </div>
  );
}
