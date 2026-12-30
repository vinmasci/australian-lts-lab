'use client';

import { useSyncExternalStore } from 'react';
import { createContributionSession } from '@/lib/contribution-session';
import { ausbugAuth, getTabAuth } from '@/lib/firebase-review-client';

const session = createContributionSession(ausbugAuth, getTabAuth);

export function useContributionSession() {
  const state = useSyncExternalStore(session.subscribe, session.getSnapshot, session.getServerSnapshot);
  return { ...state, beginSignIn: () => session.beginSignIn(state.auth) };
}
