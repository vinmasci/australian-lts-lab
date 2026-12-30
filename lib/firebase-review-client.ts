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

// Keep Firebase's default storage order, but don't wait for the cross-origin
// popup helper to load on mobile before restoring an account or offering email.
export const ausbugAuth = initializeAuth(app, {
  persistence: [indexedDBLocalPersistence, browserLocalPersistence, browserSessionPersistence],
});
export const reviewAuth = ausbugAuth;

// A separate, memory-only client avoids waiting on the same stalled storage
// operation. It uses the same Firebase project and never replaces saved sessions.
export function getTabAuth() {
  const tabApp = initializeApp(app.options, APP_NAME + '-tab');
  const tabAuth = initializeAuth(tabApp, { persistence: inMemoryPersistence });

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
