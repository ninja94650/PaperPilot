import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut as firebaseSignOut,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocFromServer,
  getDocs,
  getFirestore,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  type Timestamp,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';
import type { DocumentRecord } from '../types/paperpilot';
import { formatBytes, type ApiJobRecord } from './workspaceApi';

export const NINJA_ADMIN_EMAIL = 'ninja94650@gmail.com';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signOutUser() {
  return firebaseSignOut(auth);
}

export function makeSafeDocId(prefix: string, raw: string): string {
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return `${prefix}-${slug || 'doc'}`.slice(0, 120);
}

export async function upsertUserProfile() {
  const user = auth.currentUser;
  if (!user || !user.email) return;
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snapshot = await getDocFromServer(ref);
    const displayName = (user.displayName || user.email.split('@')[0] || 'User').slice(0, 120);
    const email = user.email.slice(0, 200);
    const photoURL = (user.photoURL || '').slice(0, 500);

    if (snapshot.exists()) {
      await updateDoc(ref, {
        displayName,
        email,
        photoURL,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        uid: user.uid,
        displayName,
        email,
        photoURL,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    // Do not crash sign-in if profile sync hits a transient error; log structured context.
    console.warn('Profile sync failed:', path, error);
  }
}

function toIsoOrTime(value: unknown): { iso: string; label: string } {
  const ts = value as Timestamp | undefined;
  const date = ts && typeof ts.toDate === 'function' ? ts.toDate() : new Date();
  return {
    iso: date.toISOString(),
    label: date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
  };
}

export async function fetchCloudDocuments(uid: string): Promise<DocumentRecord[]> {
  const path = `users/${uid}/documents`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50),
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const { label } = toIsoOrTime(data.updatedAt);
      const kind: DocumentRecord['kind'] =
        data.kind === 'DOCX' || data.kind === 'PPTX' || data.kind === 'PNG' ? data.kind : 'PDF';
      return {
        id: docSnap.id,
        name: String(data.name || 'Untitled.pdf'),
        kind,
        pages: Number(data.pageCount) || 1,
        size: formatBytes(Number(data.sizeBytes) || 0),
        updatedAt: label,
        status: data.status === 'Archived' ? 'Archived' : data.status === 'Processing' ? 'Processing' : 'Ready',
        isStarred: Boolean(data.isStarred),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function upsertCloudDocument(
  uid: string,
  payload: {
    id?: string;
    name: string;
    pageCount: number;
    sizeBytes: number;
    status?: 'Ready' | 'Processing' | 'Archived';
    isStarred?: boolean;
  },
): Promise<string> {
  const safeName = payload.name.trim().slice(0, 255) || 'Untitled.pdf';
  const docId = payload.id && /^[a-zA-Z0-9_-]{1,128}$/.test(payload.id)
    ? payload.id
    : makeSafeDocId('doc', safeName);
  const path = `users/${uid}/documents/${docId}`;
  const ref = doc(db, `users/${uid}/documents`, docId);
  const ext = safeName.split('.').pop()?.toUpperCase();
  const kind: DocumentRecord['kind'] =
    ext === 'DOCX' || ext === 'PPTX' || ext === 'PNG' ? ext : 'PDF';

  try {
    const existingSnap = await getDocFromServer(ref);
    if (existingSnap.exists()) {
      const existingData = existingSnap.data();
      await updateDoc(ref, {
        name: safeName,
        kind,
        pageCount: Math.max(0, Math.min(5000, Math.round(payload.pageCount))),
        sizeBytes: Math.max(0, Math.min(500_000_000, Math.round(payload.sizeBytes))),
        status: payload.status ?? 'Ready',
        isStarred: payload.isStarred ?? Boolean(existingData.isStarred),
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        ownerId: uid,
        name: safeName,
        kind,
        pageCount: Math.max(0, Math.min(5000, Math.round(payload.pageCount))),
        sizeBytes: Math.max(0, Math.min(500_000_000, Math.round(payload.sizeBytes))),
        status: payload.status ?? 'Ready',
        isStarred: payload.isStarred ?? false,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function toggleCloudDocumentStar(uid: string, docId: string, nextStarred: boolean) {
  const path = `users/${uid}/documents/${docId}`;
  try {
    await updateDoc(doc(db, `users/${uid}/documents`, docId), {
      isStarred: nextStarred,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteCloudDocument(uid: string, docId: string) {
  const path = `users/${uid}/documents/${docId}`;
  try {
    await deleteDoc(doc(db, `users/${uid}/documents`, docId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function fetchCloudJobs(uid: string): Promise<ApiJobRecord[]> {
  const path = `users/${uid}/jobs`;
  try {
    const q = query(
      collection(db, path),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30),
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const data = docSnap.data();
      const { iso } = toIsoOrTime(data.createdAt);
      return {
        id: docSnap.id,
        document_id: null,
        tool: String(data.tool || 'workspace'),
        status: data.status === 'failed' ? 'failed' : data.status === 'running' ? 'running' : 'succeeded',
        input_metadata: {
          documentName: data.documentName ? String(data.documentName) : undefined,
          pageCount: data.pageCount ? Number(data.pageCount) : undefined,
        },
        output_metadata: {
          label: data.label ? String(data.label) : undefined,
        },
        error_message: null,
        created_at: iso,
        completed_at: data.status === 'succeeded' ? iso : null,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function logCloudJob(
  uid: string,
  payload: {
    tool: string;
    status: 'succeeded' | 'failed' | 'running';
    label?: string;
    documentName?: string;
    pageCount?: number;
  },
) {
  const jobId = `job-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
  const path = `users/${uid}/jobs/${jobId}`;
  try {
    await setDoc(doc(db, `users/${uid}/jobs`, jobId), {
      ownerId: uid,
      tool: payload.tool.trim().slice(0, 80) || 'workspace',
      status: payload.status,
      label: (payload.label || '').slice(0, 240),
      documentName: (payload.documentName || '').slice(0, 255),
      pageCount: Math.max(0, Math.min(5000, Math.round(payload.pageCount ?? 0))),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}
