import type { Auth, User } from 'firebase/auth';

type Session = {
  auth: Auth;
  user: User | null;
  authReady: boolean;
};

// One session for all contribution panels, even when switching roads.
// The saved session can recover until the rider chooses a sign-in method.
export function createContributionSession(
  saved: Auth,
  getRecoveryAuth: (preparePopup: boolean) => Auth,
  { delayMs = 4000, popupWaitMs = 3000, rememberRecovery }: {
    delayMs?: number;
    popupWaitMs?: number;
    rememberRecovery?: (auth: Auth) => void;
  } = {},
) {
  const initial: Session = { auth: saved, user: null, authReady: false };
  const listeners = new Set<() => void>();
  let current = initial;
  let started = false;
  let stopSaved: (() => void) | undefined;
  let stopTab: (() => void) | undefined;
  let tabChosen = false;

  function publish(auth: Auth, user: User | null) {
    // Only remember an explicitly chosen, successfully authenticated client.
    // A cancelled popup or a late callback must not change the next login.
    if (user && tabChosen && auth !== saved) rememberRecovery?.(auth);
    current = { auth, user, authReady: true };
    listeners.forEach(listener => listener());
  }

  function start() {
    started = true;
    function offerTab() {
      if (current.authReady || stopTab) return;
      const tab = getRecoveryAuth(true);
      // Keep email available even if a content blocker stalls the popup iframe.
      let expired = false;
      const fallback = setTimeout(() => {
        if (current.authReady) return;
        expired = true;
        stopTab?.();
        const email = getRecoveryAuth(false);
        stopTab = email.onAuthStateChanged(user => {
          if (!current.authReady || current.auth === email) publish(email, user);
        });
      }, popupWaitMs);
      stopTab = tab.onAuthStateChanged(user => {
        if (expired) return;
        clearTimeout(fallback);
        if (!current.authReady || current.auth === tab) publish(tab, user);
      });
    }
    const timer = setTimeout(offerTab, delayMs);
    stopSaved = saved.onAuthStateChanged(user => {
      clearTimeout(timer);
      if (tabChosen) return;
      stopTab?.();
      publish(saved, user);
    }, offerTab);
  }

  return {
    getSnapshot: () => current,
    getServerSnapshot: () => initial,
    subscribe(listener: () => void) {
      listeners.add(listener);
      if (!started) start();
      return () => { listeners.delete(listener); };
    },
    beginSignIn(auth: Auth) {
      // Don't submit credentials to a different session if recovery raced a click.
      if (current.auth !== auth || !current.authReady || current.user) return false;
      if (auth !== saved) {
        tabChosen = true;
        stopSaved?.();
      }
      return true;
    },
  };
}
