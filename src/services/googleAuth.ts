import { initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  setPersistence,
  signInWithPopup,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);

// Keep Firebase Google session persisted across reloads in the browser
setPersistence(auth, browserLocalPersistence).catch(() => {
  // Ignore if browser restricts persistence (e.g., private browsing)
});

// Validate Firestore connection on startup
async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (
      error instanceof Error &&
      error.message.includes('the client is offline')
    ) {
      console.error(
        'Please check your Firebase configuration. Firestore client is offline.'
      );
    }
    // Other errors (such as permission-denied on the probe doc) are expected.
  }
}

void testConnection();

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
    userId: string | undefined;
    email: string | null | undefined;
    emailVerified: boolean | undefined;
    isAnonymous: boolean | undefined;
    tenantId: string | null | undefined;
    providerInfo: {
      providerId: string;
      displayName: string | null;
      email: string | null;
      photoUrl: string | null;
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
        auth.currentUser?.providerData.map((provider) => ({
          providerId: provider.providerId,
          displayName: provider.displayName,
          email: provider.email,
          photoUrl: provider.photoURL,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export const GOOGLE_CONTACTS_SCOPES = [
  'https://www.googleapis.com/auth/contacts.readonly',
  'https://www.googleapis.com/auth/contacts.other.readonly',
] as const;

// In-memory only cache for Google OAuth access token (never persisted to storage)
let cachedGoogleAccessToken: string | null = null;

export interface GoogleSignInOptions {
  loginHint?: string | null;
  forceAccountSelect?: boolean;
  includeContactsScopes?: boolean;
}

export const initAuth = (
  onSignedIn?: (user: User) => void,
  onSignedOut?: () => void
) => {
  return onAuthStateChanged(auth, (user: User | null) => {
    if (user) {
      onSignedIn?.(user);
    } else {
      cachedGoogleAccessToken = null;
      onSignedOut?.();
    }
  });
};

export const googleSignIn = async (
  options?: GoogleSignInOptions
): Promise<{ user: User; accessToken: string | null }> => {
  const provider = new GoogleAuthProvider();
  if (options?.includeContactsScopes !== false) {
    for (const scope of GOOGLE_CONTACTS_SCOPES) {
      provider.addScope(scope);
    }
  }
  const customParams: Record<string, string> = {};
  if (options?.forceAccountSelect || !options?.loginHint) {
    customParams.prompt = 'select_account';
  } else {
    customParams.login_hint = options.loginHint;
  }
  provider.setCustomParameters(customParams);
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedGoogleAccessToken = credential?.accessToken || null;
  return { user: result.user, accessToken: cachedGoogleAccessToken };
};

export const requestGoogleContactsAccess = async (
  loginHint?: string | null
): Promise<string | null> => {
  const provider = new GoogleAuthProvider();
  for (const scope of GOOGLE_CONTACTS_SCOPES) {
    provider.addScope(scope);
  }
  const customParams: Record<string, string> = {};
  if (loginHint) {
    customParams.login_hint = loginHint;
  }
  provider.setCustomParameters(customParams);
  const result = await signInWithPopup(auth, provider);
  const credential = GoogleAuthProvider.credentialFromResult(result);
  cachedGoogleAccessToken = credential?.accessToken || null;
  return cachedGoogleAccessToken;
};

export const getGoogleContactsAccessToken = (): string | null => {
  return cachedGoogleAccessToken;
};

export const clearGoogleContactsAccessToken = (): void => {
  cachedGoogleAccessToken = null;
};

export const getFirebaseIdToken = async (
  forceRefresh = false
): Promise<string | null> => {
  const currentUser = auth.currentUser;
  if (!currentUser) return null;
  try {
    return await currentUser.getIdToken(forceRefresh);
  } catch {
    return null;
  }
};

export const logout = async (): Promise<void> => {
  cachedGoogleAccessToken = null;
  await auth.signOut();
};
