import type { NavRoute, PdfPageItem, RevisionEntry } from '../types/paperpilot';

const DB_NAME = 'PaperPilotWorkspaceDB';
const DB_VERSION = 2;
const STORE_NAME = 'workspace';
const SESSION_KEY = 'paperpilot_draft_session_v2';
const METADATA_KEY = 'paperpilot_draft_metadata_v2';
const LEGACY_METADATA_KEY = 'paperpilot_draft_metadata';

export interface AutosavePayload {
  version: number;
  timestamp: number;
  activeRoute: NavRoute;
  documentName: string;
  documentSize: string;
  pages: PdfPageItem[];
  revisions: RevisionEntry[];
}

function openWorkspaceDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined' || !window.indexedDB) {
      reject(new Error('IndexedDB not supported'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = (event) => {
      const db = (event.target as IDBOpenDBRequest).result;
      if (db.objectStoreNames.contains(STORE_NAME)) {
        db.deleteObjectStore(STORE_NAME);
      }
      db.createObjectStore(STORE_NAME, { keyPath: 'id' });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function saveAutosaveSession(payload: Omit<AutosavePayload, 'version' | 'timestamp'>): Promise<number> {
  const timestamp = Date.now();
  const fullPayload: AutosavePayload = {
    version: 2,
    timestamp,
    ...payload,
  };

  try {
    const db = await openWorkspaceDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      const req = store.put({ id: SESSION_KEY, data: fullPayload });
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // Fallback to localStorage below if IndexedDB is unavailable
  }

  try {
    localStorage.removeItem(LEGACY_METADATA_KEY);
    localStorage.setItem(
      METADATA_KEY,
      JSON.stringify({
        timestamp,
        activeRoute: payload.activeRoute,
        documentName: payload.documentName,
        documentSize: payload.documentSize,
        pageCount: payload.pages.length,
      }),
    );
  } catch {
    // Ignore storage quota errors
  }

  return timestamp;
}

export async function loadAutosaveSession(): Promise<AutosavePayload | null> {
  try {
    localStorage.removeItem(LEGACY_METADATA_KEY);
  } catch {
    // ignore storage errors
  }

  try {
    const db = await openWorkspaceDB();
    const record = await new Promise<{ id: string; data: AutosavePayload } | undefined>(
      (resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(SESSION_KEY);
        req.onsuccess = () => resolve(req.result as { id: string; data: AutosavePayload } | undefined);
        req.onerror = () => reject(req.error);
      },
    );
    const data = record?.data;
    if (
      data &&
      data.version === 2 &&
      data.pages?.length &&
      !(
        data.documentName === 'Q4_Financial_Summary.pdf' &&
        data.pages[0]?.title === 'Executive Revenue & Margin Overview'
      )
    ) {
      return data;
    }
  } catch {
    // ignore IndexedDB read errors
  }
  return null;
}

export async function clearAutosaveSession(): Promise<void> {
  try {
    localStorage.removeItem(LEGACY_METADATA_KEY);
    localStorage.removeItem(METADATA_KEY);
    const db = await openWorkspaceDB();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const req = tx.objectStore(STORE_NAME).clear();
      req.onsuccess = () => resolve();
      req.onerror = () => reject(req.error);
    });
  } catch {
    // ignore clear errors
  }
}

export function formatRelativeTime(timestamp: number): string {
  if (!timestamp) return '';
  const diffSec = Math.floor((Date.now() - timestamp) / 1000);
  if (diffSec < 5) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  return `${diffDays}d ago`;
}
