import 'dotenv/config';
import express, { type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

interface StoredDocMeta {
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

interface StoredJobMeta {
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

// Local in-memory workspace metadata mirrors the Supabase schema
// (public.documents & public.processing_jobs) when running without cloud env vars.
const documentsStore: StoredDocMeta[] = [
  {
    id: 'doc-q4-financial-summary',
    name: 'Q4_Financial_Summary.pdf',
    mime_type: 'application/pdf',
    size_bytes: 2_516_582,
    page_count: 4,
    status: 'ready',
    storage_path: 'local/Q4_Financial_Summary.pdf',
    created_at: '2026-12-12T14:03:00.000Z',
    updated_at: '2026-12-16T09:28:00.000Z',
  },
];

const jobsStore: StoredJobMeta[] = [];

const ALLOWED_JOB_STATUSES = new Set([
  'queued',
  'running',
  'succeeded',
  'failed',
  'cancelled',
]);

const ALLOWED_DOC_STATUSES = new Set([
  'uploaded',
  'processing',
  'ready',
  'failed',
  'deleted',
]);

function getBackendCapabilities() {
  const supabaseUrl = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL || '';
  const supabaseConfigured = Boolean(
    supabaseUrl && !supabaseUrl.includes('your-project.supabase.co'),
  );
  const neonConfigured = Boolean(process.env.NEON_DATABASE_URL);
  return {
    supabaseConfigured,
    neonConfigured,
    storageMode: supabaseConfigured ? 'supabase' : 'browser-first-local',
  };
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Health endpoint matching ninja94650/PaperPilot- /api/health contract
  app.get('/api/health', (_req: Request, res: Response) => {
    const caps = getBackendCapabilities();
    res.json({
      name: 'PaperPilot',
      status: 'ok',
      version: '0.2.0',
      processingMode: 'browser-first-mvp',
      storageMode: caps.storageMode,
      supabaseConfigured: caps.supabaseConfigured,
      neonConfigured: caps.neonConfigured,
      timestamp: new Date().toISOString(),
    });
  });

  // Document metadata endpoints (mirrors public.documents schema)
  app.get('/api/documents', (_req: Request, res: Response) => {
    res.json({
      documents: documentsStore.filter((d) => d.status !== 'deleted'),
    });
  });

  app.post('/api/documents', (req: Request, res: Response) => {
    const body = req.body as Partial<StoredDocMeta>;
    const name = typeof body.name === 'string' ? body.name.trim().slice(0, 240) : '';
    if (!name) {
      res.status(400).json({ error: 'Document name is required.' });
      return;
    }

    const now = new Date().toISOString();
    const id =
      typeof body.id === 'string' && body.id.trim()
        ? body.id.trim().slice(0, 120)
        : `doc-${Date.now()}`;
    const sizeBytes =
      typeof body.size_bytes === 'number' && Number.isFinite(body.size_bytes) && body.size_bytes >= 0
        ? Math.round(body.size_bytes)
        : 0;
    const pageCount =
      typeof body.page_count === 'number' && Number.isFinite(body.page_count) && body.page_count >= 0
        ? Math.round(body.page_count)
        : 1;
    const status =
      typeof body.status === 'string' && ALLOWED_DOC_STATUSES.has(body.status)
        ? (body.status as StoredDocMeta['status'])
        : 'ready';
    const mimeType =
      typeof body.mime_type === 'string' && body.mime_type.trim()
        ? body.mime_type.trim().slice(0, 120)
        : 'application/pdf';

    const existing = documentsStore.find((d) => d.id === id);
    if (existing) {
      existing.name = name;
      existing.mime_type = mimeType;
      existing.size_bytes = sizeBytes;
      existing.page_count = pageCount;
      existing.status = status;
      existing.updated_at = now;
      res.json({ document: existing });
      return;
    }

    const created: StoredDocMeta = {
      id,
      name,
      mime_type: mimeType,
      size_bytes: sizeBytes,
      page_count: pageCount,
      status,
      storage_path: `local/${name.replace(/[^a-zA-Z0-9._-]/g, '_')}`,
      created_at: now,
      updated_at: now,
    };
    documentsStore.unshift(created);
    res.status(201).json({ document: created });
  });

  app.delete('/api/documents/:id', (req: Request, res: Response) => {
    const id = String(req.params.id || '');
    const doc = documentsStore.find((d) => d.id === id);
    if (!doc) {
      res.status(404).json({ error: 'Document not found.' });
      return;
    }
    doc.status = 'deleted';
    doc.updated_at = new Date().toISOString();
    res.json({ deleted: true, id });
  });

  // Processing jobs endpoints (mirrors public.processing_jobs schema)
  app.get('/api/jobs', (_req: Request, res: Response) => {
    res.json({ jobs: jobsStore.slice(0, 50) });
  });

  app.post('/api/jobs', (req: Request, res: Response) => {
    const body = req.body as Partial<StoredJobMeta>;
    const tool = typeof body.tool === 'string' ? body.tool.trim().slice(0, 64) : '';
    if (!tool) {
      res.status(400).json({ error: 'Job tool name is required.' });
      return;
    }

    const status =
      typeof body.status === 'string' && ALLOWED_JOB_STATUSES.has(body.status)
        ? (body.status as StoredJobMeta['status'])
        : 'succeeded';
    const now = new Date().toISOString();

    const job: StoredJobMeta = {
      id: `job-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      document_id: typeof body.document_id === 'string' ? body.document_id : null,
      tool,
      status,
      input_metadata:
        body.input_metadata && typeof body.input_metadata === 'object'
          ? body.input_metadata
          : {},
      output_metadata:
        body.output_metadata && typeof body.output_metadata === 'object'
          ? body.output_metadata
          : {},
      error_message:
        typeof body.error_message === 'string' ? body.error_message.slice(0, 500) : null,
      created_at: now,
      completed_at:
        status === 'succeeded' || status === 'failed' || status === 'cancelled'
          ? now
          : null,
    };

    jobsStore.unshift(job);
    res.status(201).json({ job });
  });

  if (!isProduction) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (_req: Request, res: Response) => {
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`PaperPilot server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start PaperPilot server:', err);
  process.exit(1);
});
