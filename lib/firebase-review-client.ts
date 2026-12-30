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

// Let Firebase prepare its popup iframe up front on Safari and mobile.
// Fetching it after a click can outlast Safari's user activation window.
export const ausbugAuth = initializeAuth(app, {
  ...(typeof window !== 'undefined' ? { popupRedirectResolver: browserPopupRedirectResolver } : {}),
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});
export const reviewAuth = ausbugAuth;

// A separate, memory-only client avoids waiting on the same stalled storage
// operation. It uses the same Firebase project and never replaces saved sessions.
export function getTabAuth(preparePopup = true) {
  const tabApp = initializeApp(app.options, APP_NAME + (preparePopup ? '-tab' : '-email'));
  const tabAuth = initializeAuth(tabApp, {
    persistence: inMemoryPersistence,
    ...(preparePopup ? { popupRedirectResolver: browserPopupRedirectResolver } : {}),
  });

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
