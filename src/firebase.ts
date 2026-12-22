import { FirebaseApp, getApps, initializeApp } from 'firebase/app';
import {
  Auth,
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  inMemoryPersistence,
  setPersistence,
} from 'firebase/auth';
import {
  Firestore,
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const FIREBASE_CONFIG = firebaseConfig;

export const ADMIN_EMAILS = new Set<string>([
  'martinantoinede@gmail.com',
  'keanu111400@gmail.com',
]);

export const app: FirebaseApp = getApps().length
  ? getApps()[0]
  : initializeApp(firebaseConfig);

function initPersistentFirestore(firebaseApp: FirebaseApp): Firestore {
  const databaseId = firebaseConfig.firestoreDatabaseId;
  try {
    return initializeFirestore(
      firebaseApp,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      databaseId
    );
  } catch {
    return getFirestore(firebaseApp, databaseId);
  }
}

// CRITICAL: Always pass the explicit named database ID from firebase-applet-config.json
export const db: Firestore = initPersistentFirestore(app);
export const auth: Auth = getAuth(app);

// Persist sessions cleanly across reloads and tabs
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore persistence errors in restricted private browsing modes
});

export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

let secondaryApp: FirebaseApp | null = null;
export function getSecondaryAuth(): Auth {
  if (!secondaryApp) {
    const existing = getApps().find((a) => a.name === 'admin-creator');
    secondaryApp = existing || initializeApp(firebaseConfig, 'admin-creator');
  }
  const secAuth = getAuth(secondaryApp);
  void setPersistence(secAuth, inMemoryPersistence).catch(() => {});
  return secAuth;
}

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
  path: string | null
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

export function isFirebaseAdminUser(): boolean {
  const user = auth.currentUser;
  if (!user || !user.email) return false;
  return Boolean(user.emailVerified && ADMIN_EMAILS.has(user.email.toLowerCase()));
}

export type CloudConnectionState = 'checking' | 'connected' | 'offline' | 'error';

let lastConnectionState: CloudConnectionState = 'checking';
let lastConnectionCheckedAt = '';
let lastConnectionMessage = '';

export function getCloudConnectionStatus() {
  return {
    state: lastConnectionState,
    checkedAt: lastConnectionCheckedAt,
    message: lastConnectionMessage,
    projectId: firebaseConfig.projectId,
    databaseId: firebaseConfig.firestoreDatabaseId,
  };
}

export async function testConnection(): Promise<boolean> {
  lastConnectionState = 'checking';
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    lastConnectionState = 'connected';
    lastConnectionCheckedAt = new Date().toISOString();
    lastConnectionMessage = 'Cloud Firestore is online and ready.';
    return true;
  } catch (error) {
    lastConnectionCheckedAt = new Date().toISOString();
    const msg = error instanceof Error ? error.message : String(error);
    if (msg.toLowerCase().includes('the client is offline')) {
      lastConnectionState = 'offline';
      lastConnectionMessage = 'Offline mode — showing saved Circle data until connection returns.';
      console.error('Please check your Firebase configuration.');
      return false;
    }
    // A missing /test/connection doc or rule check still proves the backend responded
    if (msg.toLowerCase().includes('permission') || msg.toLowerCase().includes('not found')) {
      lastConnectionState = 'connected';
      lastConnectionMessage = 'Cloud Firestore responded normally.';
      return true;
    }
    lastConnectionState = 'error';
    lastConnectionMessage = msg;
    return false;
  }
}

void testConnection();
