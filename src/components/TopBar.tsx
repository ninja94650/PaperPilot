import React, { useEffect, useMemo, useRef, useState } from 'react';
import { LogIn, Menu, Moon, Search, Sun } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import type { NavRoute } from '../types/paperpilot';

interface TopBarProps {
  activeRoute: NavRoute;
  theme: 'dark' | 'light';
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onToggleTheme: () => void;
  onOpenMobileMenu: () => void;
  onNavigate: (route: NavRoute) => void;
  documentName: string;
}

const ROUTE_LABELS: Record<NavRoute, string> = {
  dashboard: 'Dashboard',
  'all-tools': 'All Tools',
  'pdf-tools': 'PDF Tools',
  'pdf-studio': 'PDF Studio',
  'picture-studio': 'Picture Studio',
  'word-studio': 'Word Studio',
  'presentation-studio': 'Presentation Studio',
  'my-files': 'My Files',
  'recent-documents': 'Recent Documents',
  'revision-history': 'Revision History',
  settings: 'Settings',
  help: 'Help & Support',
  profile: 'Account Profile',
  admin: 'Ninja Admin',
};

const QUICK_RESULTS: { label: string; category: string; route: NavRoute }[] = [
  { label: 'PDF Studio — Active Document Editor', category: 'Studio', route: 'pdf-studio' },
  { label: 'Merge, Split & Rotate PDFs', category: 'PDF Tools', route: 'pdf-tools' },
  { label: 'Picture Studio', category: 'Studio', route: 'picture-studio' },
  { label: 'Word Studio', category: 'Studio', route: 'word-studio' },
  { label: 'Presentation Studio', category: 'Studio', route: 'presentation-studio' },
  { label: 'All Tools Directory', category: 'Workspace', route: 'all-tools' },
  { label: 'My Files Library', category: 'Library', route: 'my-files' },
  { label: 'Recent Documents', category: 'Library', route: 'recent-documents' },
  { label: 'Revision History', category: 'Library', route: 'revision-history' },
  { label: 'Settings & Privacy', category: 'System', route: 'settings' },
];

export function TopBar({
  activeRoute,
  theme,
  searchQuery,
  onSearchChange,
  onToggleTheme,
  onOpenMobileMenu,
  onNavigate,
  documentName,
}: TopBarProps) {
  const { user, signIn, isNinjaAdmin } = useAuth();
  const [searchFocused, setSearchFocused] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const displayName = user?.displayName || user?.email?.split('@')[0] || 'Cloud Account';
  const initials = displayName
    .split(/\s+/)
    .filter(Boolean)
    .map((p) => p[0])
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'CC';

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        inputRef.current?.focus();
      } else if (e.key === 'Escape') {
        setSearchFocused(false);
        inputRef.current?.blur();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const filteredResults = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const pool = documentName
      ? [
          {
            label: documentName,
            category: 'Open PDF',
            route: 'pdf-studio' as NavRoute,
          },
          ...QUICK_RESULTS,
        ]
      : QUICK_RESULTS;
    if (!q) return pool.slice(0, 6);
    return pool.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q),
    );
  }, [searchQuery, documentName]);

  return (
    <header className="sticky top-0 z-20 h-14 bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border-b border-light-outline-variant dark:border-dark-outline-variant px-4 lg:px-6 flex items-center justify-between gap-4 shrink-0">
      {/* Left: Mobile Menu + Breadcrumb */}
      <div className="flex items-center gap-3 min-w-0">
        <button
          type="button"
          onClick={onOpenMobileMenu}
          aria-label="Open navigation menu"
          className="lg:hidden inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline-variant dark:border-dark-outline-variant text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
        >
          <Menu className="w-[18px] h-[18px]" />
        </button>

        <nav aria-label="Breadcrumb" className="hidden sm:flex items-center gap-1.5 text-[13px] whitespace-nowrap">
          <button
            type="button"
            onClick={() => onNavigate('dashboard')}
            className="text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface transition-colors cursor-pointer"
          >
            Workspace
          </button>
          <span className="text-light-outline dark:text-dark-outline" aria-hidden="true">
            /
          </span>
          <span className="font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
            {ROUTE_LABELS[activeRoute]}
          </span>
        </nav>
      </div>

      {/* Center: Global Search */}
      <div className="relative flex items-center flex-1 max-w-md justify-end sm:justify-center">
        <label className="relative flex items-center w-full max-w-sm">
          <span className="sr-only">Search files and tools</span>
          <Search
            className="w-4 h-4 text-light-on-surface-variant dark:text-dark-on-surface-variant absolute left-3 pointer-events-none"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="search"
            value={searchQuery}
            onChange={(e) => onSearchChange(e.target.value)}
            onFocus={() => setSearchFocused(true)}
            onBlur={() => setTimeout(() => setSearchFocused(false), 160)}
            placeholder="Search files, PDF tools, or studios..."
            className="w-full rounded bg-light-surface-container-low dark:bg-dark-surface-container-low border border-light-outline-variant dark:border-dark-outline-variant pl-9 pr-12 py-1.5 font-body text-[13px] text-light-on-surface dark:text-dark-on-surface placeholder:text-light-on-surface-variant dark:placeholder:text-dark-on-surface-variant focus:bg-light-surface-container-lowest dark:focus:bg-dark-surface-container focus:border-light-primary dark:focus:border-dark-primary focus:ring-1 focus:ring-light-primary dark:focus:ring-dark-primary focus:outline-none transition-colors duration-150"
          />
          <kbd className="hidden md:inline-flex items-center px-1.5 py-0.5 rounded bg-light-surface-container-lowest dark:bg-dark-surface-container-high border border-light-outline-variant dark:border-dark-outline-variant font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant absolute right-2 pointer-events-none">
            ⌘K
          </kbd>
        </label>

        {searchFocused && (
          <div className="absolute top-full left-1/2 -translate-x-1/2 mt-1.5 w-full max-w-sm rounded-lg bg-light-surface-container-lowest dark:bg-dark-surface-container border border-light-outline-variant dark:border-dark-outline-variant shadow-e2 p-1.5 z-50">
            {filteredResults.length > 0 ? (
              filteredResults.map((result) => (
                <button
                  key={`${result.route}-${result.label}`}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onNavigate(result.route);
                    onSearchChange('');
                    setSearchFocused(false);
                  }}
                  className="w-full flex items-center justify-between gap-3 px-2.5 py-2 rounded text-left hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high transition-colors cursor-pointer"
                >
                  <span className="text-[13px] text-light-on-surface dark:text-dark-on-surface truncate">
                    {result.label}
                  </span>
                  <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant shrink-0">
                    {result.category}
                  </span>
                </button>
              ))
            ) : (
              <div className="px-3 py-3 text-[13px] text-light-on-surface-variant dark:text-dark-on-surface-variant">
                No matching files or tools.
              </div>
            )}
          </div>
        )}
      </div>

      {/* Right: Theme Switcher & Account */}
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          onClick={onToggleTheme}
          aria-label="Switch color theme"
          title={theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode'}
          className="inline-flex items-center justify-center w-9 h-9 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low text-light-on-surface-variant dark:text-dark-on-surface-variant hover:text-light-on-surface dark:hover:text-dark-on-surface hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-colors duration-150 cursor-pointer"
        >
          {theme === 'dark' ? (
            <Sun className="w-[18px] h-[18px]" aria-hidden="true" />
          ) : (
            <Moon className="w-[18px] h-[18px]" aria-hidden="true" />
          )}
        </button>

        {user ? (
          <button
            type="button"
            onClick={() => onNavigate('profile')}
            aria-label={`${displayName} — Account settings`}
            className="flex items-center gap-2 pl-1.5 pr-2.5 py-1 rounded border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-lowest dark:bg-dark-surface-container-low hover:bg-light-surface-container-low dark:hover:bg-dark-surface-container-high focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0"
          >
            {user.photoURL ? (
              <img
                src={user.photoURL}
                alt={displayName}
                referrerPolicy="no-referrer"
                className="w-6 h-6 rounded-full object-cover"
              />
            ) : (
              <span className="w-6 h-6 rounded-full bg-light-secondary-container dark:bg-dark-secondary-container text-light-on-secondary-container dark:text-dark-on-secondary-container font-label text-[11px] font-medium flex items-center justify-center">
                {initials}
              </span>
            )}
            <span className="hidden md:inline font-label text-xs font-medium text-light-on-surface dark:text-dark-on-surface">
              {isNinjaAdmin ? 'Ninja' : displayName}
            </span>
          </button>
        ) : (
          <button
            type="button"
            onClick={() => {
              void signIn();
            }}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container font-label text-xs font-medium hover:opacity-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary transition-opacity cursor-pointer whitespace-nowrap shrink-0"
          >
            <LogIn className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Sign In</span>
          </button>
        )}
      </div>
    </header>
  );
}
