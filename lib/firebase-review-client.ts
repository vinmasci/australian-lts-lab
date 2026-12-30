'use client';

import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  indexedDBLocalPersistence,
  initializeAuth,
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

export function signInWithAusbugPopup(provider: AuthProvider) {
  return signInWithPopup(ausbugAuth, provider, browserPopupRedirectResolver);
}
