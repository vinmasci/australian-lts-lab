'use client';

import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  type Auth,
  signInWithPopup,
  type AuthProvider,
} from 'firebase/auth';

const APP_NAME = 'ausbug-lts-review';

const app = getApps().some((candidate) => candidate.name === APP_NAME)
  ? getApp(APP_NAME)
  : initializeApp({
      apiKey: 'AIzaSyAsij1EpdPpuhsfcClqAnBFshHfGd6WeJo',
      authDomain: 'cyaroutes.firebaseapp.com',
      projectId: 'cyaroutes',
      storageBucket: 'cyaroutes.firebasestorage.app',
      messagingSenderId: '601003510442',
      appId: '1:601003510442:web:a91daf9016922656a89ed3',
    }, APP_NAME);

// Only a client name is stored here. Firebase owns the account and credentials.
// Once a fallback login succeeds, keep using its store even after sign-out so
// an older IndexedDB session cannot reappear after a refresh.
const CLIENT_KEY = 'ausbug.lts.auth-client';
type BrowserClient = 'browser' | 'email';

function preferredClient(): BrowserClient | null {
  if (typeof window === 'undefined') return null;
  try {
    const value = window.localStorage.getItem(CLIENT_KEY);
    return value === 'browser' || value === 'email' ? value : null;
  } catch {
    return null;
  }
}

function canSaveLocally() {
  try {
    const probe = CLIENT_KEY + '.probe';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

const preferred = preferredClient();
const memoryClients = new WeakSet<Auth>();
const recoveryNames = new WeakMap<Auth, BrowserClient>();

// Keep existing sessions on the original client. On Safari, a previous
// successful recovery can now restore directly without waiting on IndexedDB.
export const ausbugAuth = preferred
  ? recoveryClient(preferred, true)
  : initializeAuth(app, {
      ...(typeof window !== 'undefined' ? { popupRedirectResolver: browserPopupRedirectResolver } : {}),
      persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
    });
export const reviewAuth = ausbugAuth;

export function isTemporaryAuth(auth: Auth) {
  return memoryClients.has(auth);
}

export function rememberRecoveryClient(auth: Auth) {
  const name = recoveryNames.get(auth);
  if (!name) return;
  try {
    window.localStorage.setItem(CLIENT_KEY, name);
  } catch {
    memoryClients.add(auth);
  }
}

export function getRecoveryAuth(preparePopup: boolean) {
  // Never start a competing durable session while an existing recovery
  // client is still restoring. Keep an in-memory escape hatch in that case.
  return recoveryClient(preparePopup ? 'browser' : 'email', !preferred && canSaveLocally());
}

function recoveryClient(kind: BrowserClient, persist: boolean) {
  const name = APP_NAME + (persist ? '-local-' : '-memory-') + kind;
  const tabApp = initializeApp(app.options, name);
  const tabAuth = initializeAuth(tabApp, {
    persistence: persist ? browserLocalPersistence : inMemoryPersistence,
    // Prepare the provider window before the click so Safari allows it.
    ...(kind === 'browser' ? { popupRedirectResolver: browserPopupRedirectResolver } : {}),
  });
  if (!persist) memoryClients.add(tabAuth);
  else recoveryNames.set(tabAuth, kind);

  // Firebase JS 12 still awaits IndexedDB for optional usage telemetry on
  // every request, even with in-memory auth. Omit that header on the isolated
  // client only. Recheck this internal hook when upgrading the Firebase SDK.
  type Heartbeat = { getHeartbeatsHeader: () => Promise<string> };
  const provider = (tabAuth as Auth & {
    heartbeatServiceProvider?: { getImmediate?: (options: { optional: true }) => Heartbeat | null };
  }).heartbeatServiceProvider;
  const telemetry = provider?.getImmediate?.({ optional: true });
  if (typeof telemetry?.getHeartbeatsHeader === 'function' && !Object.isFrozen(telemetry)) {
    telemetry.getHeartbeatsHeader = async () => '';
  }
  return tabAuth;
}

export function signInWithAusbugPopup(provider: AuthProvider, auth: Auth = ausbugAuth) {
  return signInWithPopup(auth, provider, browserPopupRedirectResolver);
}

export function popupErrorMessage(code: string) {
  switch (code) {
    case 'auth/popup-blocked':
      return 'Your browser blocked the sign-in window. Try again now, or use email.';
    case 'auth/web-storage-unsupported':
      return 'Your browser couldn’t open sign-in storage. Try signing in with email.';
    case 'auth/network-request-failed':
      return 'The sign-in service didn’t respond. Check your connection or try email.';
    case 'auth/unauthorized-domain':
      return 'This site isn’t set up for provider sign-in. Try email.';
  }
}
