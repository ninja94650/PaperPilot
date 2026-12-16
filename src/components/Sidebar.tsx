import React from 'react';
import {
  Clock,
  FileEdit,
  FileText,
  FolderOpen,
  HelpCircle,
  History,
  Home,
  Images,
  LayoutGrid,
  Presentation,
  Settings,
  Shield,
  X,
  FileCheck2,
  FileType2,
} from 'lucide-react';
import type { NavRoute } from '../types/paperpilot';

interface SidebarProps {
  activeRoute: NavRoute;
  isOpenMobile: boolean;
  onNavigate: (route: NavRoute) => void;
  onCloseMobile: () => void;
}

interface NavItemConfig {
  route: NavRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const CORE_ITEMS: NavItemConfig[] = [
  { route: 'dashboard', label: 'Dashboard', icon: Home },
  { route: 'all-tools', label: 'All Tools', icon: LayoutGrid },
  { route: 'pdf-tools', label: 'PDF Tools', icon: FileType2 },
];

const STUDIO_ITEMS: NavItemConfig[] = [
  { route: 'pdf-studio', label: 'PDF Studio', icon: FileEdit },
  { route: 'picture-studio', label: 'Picture Studio', icon: Images },
  { route: 'word-studio', label: 'Word Studio', icon: FileText },
  { route: 'presentation-studio', label: 'Presentation Studio', icon: Presentation },
];

const LIBRARY_ITEMS: NavItemConfig[] = [
  { route: 'my-files', label: 'My Files', icon: FolderOpen },
  { route: 'recent-documents', label: 'Recent Documents', icon: Clock },
  { route: 'revision-history', label: 'Revision History', icon: History },
];

export function Sidebar({
  activeRoute,
  isOpenMobile,
  onNavigate,
  onCloseMobile,
}: SidebarProps) {
  const renderNavItem = (item: NavItemConfig) => {
    const Icon = item.icon;
    const isActive = activeRoute === item.route;

    return (
      <button
        key={item.route}
        type="button"
        onClick={() => {
          onNavigate(item.route);
          onCloseMobile();
        }}
        aria-current={isActive ? 'page' : undefined}
        className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded text-left font-label text-sm font-medium transition-colors duration-150 cursor-pointer whitespace-nowrap shrink-0 ${
          isActive
            ? 'border border-light-outline-variant dark:border-dark-outline-variant bg-light-surface-container-low dark:bg-dark-surface-container-high text-light-primary dark:text-dark-on-surface'
            : 'border border-transparent text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container hover:text-light-on-surface dark:hover:text-dark-on-surface'
        }`}
      >
        <Icon
          className={`w-[18px] h-[18px] shrink-0 ${
            isActive ? 'text-light-primary dark:text-dark-primary' : ''
          }`}
        />
        <span className="truncate">{item.label}</span>
      </button>
    );
  };

  return (
    <>
      {isOpenMobile && (
        <div
          className="fixed inset-0 z-30 bg-black/50 lg:hidden"
          onClick={onCloseMobile}
          aria-hidden="true"
        />
      )}

      <aside
        aria-label="Primary navigation"
        className={`fixed inset-y-0 left-0 z-40 w-60 min-h-screen flex flex-col bg-light-surface-container-lowest dark:bg-dark-surface-container-lowest border-r border-light-outline-variant dark:border-dark-outline-variant transform transition-transform duration-200 ease-out shrink-0 lg:static lg:translate-x-0 ${
          isOpenMobile ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        {/* Brand Header */}
        <div className="h-14 px-4 flex items-center justify-between border-b border-light-outline-variant dark:border-dark-outline-variant shrink-0">
          <button
            type="button"
            onClick={() => {
              onNavigate('dashboard');
              onCloseMobile();
            }}
            className="flex items-center gap-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary dark:focus-visible:ring-dark-primary rounded cursor-pointer"
          >
            <div className="w-8 h-8 rounded bg-light-primary-container dark:bg-dark-primary-container text-light-on-primary dark:text-dark-on-primary-container flex items-center justify-center shrink-0">
              <FileCheck2 className="w-[18px] h-[18px]" aria-hidden="true" />
            </div>
            <div className="flex flex-col">
              <span className="font-headline text-sm font-semibold text-light-on-surface dark:text-dark-on-surface leading-none tracking-tight">
                PAPERPILOT
              </span>
              <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant mt-0.5 leading-tight">
                FREE OS · v2.4
              </span>
            </div>
          </button>

          <button
            type="button"
            onClick={onCloseMobile}
            aria-label="Close navigation"
            className="lg:hidden inline-flex items-center justify-center w-8 h-8 rounded text-light-on-surface-variant dark:text-dark-on-surface-variant hover:bg-light-surface-container dark:hover:bg-dark-surface-container focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-light-primary"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Groups */}
        <nav className="flex-1 overflow-y-auto px-3 py-4 flex flex-col gap-6">
          <div className="flex flex-col gap-1">{CORE_ITEMS.map(renderNavItem)}</div>

          <div className="flex flex-col gap-1">
            <div className="px-2.5 pb-1">
              <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tracking-wider">
                Studios
              </span>
            </div>
            {STUDIO_ITEMS.map(renderNavItem)}
          </div>

          <div className="flex flex-col gap-1">
            <div className="px-2.5 pb-1">
              <span className="font-mono text-[11px] text-light-on-surface-variant dark:text-dark-on-surface-variant tracking-wider">
                Library
              </span>
            </div>
            {LIBRARY_ITEMS.map(renderNavItem)}
          </div>
        </nav>

        {/* Footer */}
        <div className="p-3 border-t border-light-outline-variant dark:border-dark-outline-variant flex flex-col gap-1 shrink-0">
          {renderNavItem({ route: 'admin', label: 'Ninja Admin', icon: Shield })}
          {renderNavItem({ route: 'settings', label: 'Settings', icon: Settings })}
          {renderNavItem({ route: 'help', label: 'Help & Support', icon: HelpCircle })}
        </div>
      </aside>
    </>
  );
}
