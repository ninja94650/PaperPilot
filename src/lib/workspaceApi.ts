export interface ApiDocumentRecord {
  id: string;
  name: string;
  mime_type: string;
  size_bytes: number;
  page_count: number;
  status: 'uploaded' | 'processing' | 'ready' | 'failed' | 'deleted';
  storage_path: string;
  created_at: string;
  updated_at: string;
}

export interface ApiJobRecord {
  id: string;
  document_id: string | null;
  tool: string;
  status: 'queued' | 'running' | 'succeeded' | 'failed' | 'cancelled';
  input_metadata: Record<string, unknown>;
  output_metadata: Record<string, unknown>;
  error_message: string | null;
  created_at: string;
  completed_at: string | null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export async function fetchWorkspaceDocuments(): Promise<ApiDocumentRecord[] | null> {
  try {
    const res = await fetch('/api/documents');
    if (!res.ok) return null;
    const data = (await res.json()) as { documents?: ApiDocumentRecord[] };
    return Array.isArray(data.documents) ? data.documents : null;
  } catch {
    return null;
  }
}

export async function upsertWorkspaceDocument(payload: {
  id?: string;
  name: string;
  mime_type?: string;
  size_bytes?: number;
  page_count?: number;
  status?: ApiDocumentRecord['status'];
}): Promise<ApiDocumentRecord | null> {
  try {
    const res = await fetch('/api/documents', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { document?: ApiDocumentRecord };
    return data.document ?? null;
  } catch {
    return null;
  }
}

export async function deleteWorkspaceDocument(id: string): Promise<boolean> {
  try {
    const res = await fetch(`/api/documents/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
    return res.ok;
  } catch {
    return false;
  }
}

export async function fetchWorkspaceJobs(): Promise<ApiJobRecord[] | null> {
  try {
    const res = await fetch('/api/jobs');
    if (!res.ok) return null;
    const data = (await res.json()) as { jobs?: ApiJobRecord[] };
    return Array.isArray(data.jobs) ? data.jobs : null;
  } catch {
    return null;
  }
}

export async function logWorkspaceJob(payload: {
  tool: string;
  status?: ApiJobRecord['status'];
  input_metadata?: Record<string, unknown>;
  output_metadata?: Record<string, unknown>;
}): Promise<ApiJobRecord | null> {
  try {
    const res = await fetch('/api/jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as { job?: ApiJobRecord };
    return data.job ?? null;
  } catch {
    return null;
  }
}
