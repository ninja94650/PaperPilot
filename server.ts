import 'dotenv/config';
import crypto from 'crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

// Ninja Admin configuration (secrets stay exclusively on server)
const ADMIN_NAME = 'Ninja';
const ADMIN_EMAIL = (process.env.ADMIN_EMAIL || 'ninja94650@gmail.com').trim().toLowerCase();
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : crypto.randomBytes(32).toString('hex');
const TOKEN_TTL_MS = 4 * 60 * 60 * 1000;

let claimedAdminPasswordSalt: string | null = null;
let claimedAdminPasswordHash: string | null = null;
const revokedTokens = new Set<string>();

function hashPassword(password: string, salt: string): Buffer {
  return crypto.scryptSync(password, salt, 64);
}

function safeEqualText(a: string, b: string): boolean {
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function verifyAdminPassword(candidate: string): boolean {
  const envPass = process.env.ADMIN_PASSWORD;
  if (envPass && envPass.length > 0) {
    return safeEqualText(candidate, envPass);
  }
  if (!claimedAdminPasswordSalt || !claimedAdminPasswordHash) {
    return false;
  }
  const derived = hashPassword(candidate, claimedAdminPasswordSalt);
  const expected = Buffer.from(claimedAdminPasswordHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

function signAdminToken(email: string): string {
  const payload = Buffer.from(
    JSON.stringify({
      sub: email,
      role: 'admin',
      name: ADMIN_NAME,
      exp: Date.now() + TOKEN_TTL_MS,
      jti: crypto.randomBytes(8).toString('hex'),
    }),
  ).toString('base64url');
  const sig = crypto.createHmac('sha256', SESSION_SECRET).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function verifyAdminToken(token: string): { sub: string; name: string; role: string } | null {
  if (!token || revokedTokens.has(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payloadB64)
    .digest('base64url');
  if (!safeEqualText(sigB64, expectedSig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')) as {
      sub?: string;
      name?: string;
      role?: string;
      exp?: number;
    };
    if (parsed.role !== 'admin' || !parsed.exp || Date.now() > parsed.exp || !parsed.sub) {
      return null;
    }
    return { sub: parsed.sub, name: parsed.name || ADMIN_NAME, role: parsed.role };
  } catch {
    return null;
  }
}

function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const token = extractBearerToken(req);
  const verified = verifyAdminToken(token);
  if (!verified) {
    res.status(401).json({ error: 'Unauthorized. Please sign in as Ninja.' });
    return;
  }
  next();
}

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
const documentsStore: StoredDocMeta[] = [];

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
    storageMode: supabaseConfigured ? 'supabase' : 'firebase-cloud',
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

  // ---- Ninja Admin Portal Routes ----
  app.get('/api/admin/status', (_req: Request, res: Response) => {
    const envConfigured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length > 0);
    const hasClaimed = Boolean(claimedAdminPasswordHash);
    res.json({
      adminName: ADMIN_NAME,
      configured: envConfigured || hasClaimed,
      needsSetup: !envConfigured && !hasClaimed,
      source: envConfigured ? 'env' : hasClaimed ? 'claimed' : 'unclaimed',
    });
  });

  // One-time first-run password claim when ADMIN_PASSWORD is not configured in env
  app.post('/api/admin/setup', (req: Request, res: Response) => {
    const envConfigured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length > 0);
    if (envConfigured || claimedAdminPasswordHash) {
      res.status(409).json({ error: 'Admin password is already configured.' });
      return;
    }
    const { email, password } = (req.body || {}) as { email?: string; password?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPass = typeof password === 'string' ? password : '';
    if (!safeEqualText(cleanEmail, ADMIN_EMAIL)) {
      res.status(403).json({ error: 'Only the authorized admin email can claim this portal.' });
      return;
    }
    if (cleanPass.length < 8) {
      res.status(400).json({ error: 'Password must be at least 8 characters long.' });
      return;
    }
    const salt = crypto.randomBytes(16).toString('hex');
    claimedAdminPasswordSalt = salt;
    claimedAdminPasswordHash = hashPassword(cleanPass, salt).toString('hex');
    const token = signAdminToken(cleanEmail);
    res.status(201).json({
      token,
      admin: { name: ADMIN_NAME, email: cleanEmail, role: 'admin' },
    });
  });

  app.post('/api/admin/login', (req: Request, res: Response) => {
    const envConfigured = Boolean(process.env.ADMIN_PASSWORD && process.env.ADMIN_PASSWORD.length > 0);
    if (!envConfigured && !claimedAdminPasswordHash) {
      res.status(503).json({ error: 'Admin portal requires initial setup first.' });
      return;
    }
    const { email, password } = (req.body || {}) as { email?: string; password?: string };
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    const cleanPass = typeof password === 'string' ? password : '';
    if (!safeEqualText(cleanEmail, ADMIN_EMAIL) || !verifyAdminPassword(cleanPass)) {
      res.status(401).json({ error: 'Invalid admin credentials.' });
      return;
    }
    const token = signAdminToken(cleanEmail);
    res.json({
      token,
      admin: { name: ADMIN_NAME, email: cleanEmail, role: 'admin' },
    });
  });

  app.post('/api/admin/logout', (req: Request, res: Response) => {
    const token = extractBearerToken(req);
    if (token) revokedTokens.add(token);
    res.json({ ok: true });
  });

  app.get('/api/admin/overview', requireAdmin, (_req: Request, res: Response) => {
    const caps = getBackendCapabilities();
    const activeDocs = documentsStore.filter((d) => d.status !== 'deleted');
    res.json({
      adminName: ADMIN_NAME,
      uptimeSeconds: Math.floor(process.uptime()),
      storageMode: caps.storageMode,
      supabaseConfigured: caps.supabaseConfigured,
      neonConfigured: caps.neonConfigured,
      totals: {
        documents: activeDocs.length,
        deletedDocuments: documentsStore.length - activeDocs.length,
        jobs: jobsStore.length,
        storageBytes: activeDocs.reduce((sum, d) => sum + d.size_bytes, 0),
      },
      documents: activeDocs,
      jobs: jobsStore.slice(0, 50),
    });
  });

  app.delete('/api/admin/documents/:id', requireAdmin, (req: Request, res: Response) => {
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

  app.post('/api/admin/jobs/clear', requireAdmin, (_req: Request, res: Response) => {
    jobsStore.length = 0;
    res.json({ cleared: true });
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
