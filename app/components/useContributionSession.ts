'use client';

import { useSyncExternalStore } from 'react';
import { createContributionSession } from '@/lib/contribution-session';
import { ausbugAuth, getRecoveryAuth, isTemporaryAuth, rememberRecoveryClient } from '@/lib/firebase-review-client';

const session = createContributionSession(ausbugAuth, getRecoveryAuth, {
  rememberRecovery: rememberRecoveryClient,
});

export function useContributionSession() {
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getServerSnapshot);
  return { ...state, temporary: isTemporaryAuth(state.auth), beginSignIn: () => session.beginSignIn(state.auth) };
}
