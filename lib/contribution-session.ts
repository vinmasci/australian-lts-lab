import type { Auth, User } from 'firebase/auth';

type Session = {
  auth: Auth;
  user: User | null;
  authReady: boolean;
  temporary: boolean;
};

// One session for all contribution panels, even when switching roads.
// The saved session can recover until the rider chooses a sign-in method.
export function createContributionSession(saved: Auth, getTabAuth: () => Auth, delayMs = 4000) {
  const initial: Session = { auth: saved, user: null, authReady: false, temporary: false };
  const listeners = new Set<() => void>();
  let current = initial;
  let started = false;
  let stopSaved: (() => void) | undefined;
  let stopTab: (() => void) | undefined;
  let tabChosen = false;

  function publish(auth: Auth, user: User | null) {
    current = { auth, user, authReady: true, temporary: auth !== saved };
    listeners.forEach(listener => listener());
  }

  function start() {
    started = true;
    function offerTab() {
      if (current.authReady || stopTab) return;
      const tab = getTabAuth();
      stopTab = tab.onAuthStateChanged(user => {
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
      if (current.temporary) {
        tabChosen = true;
        stopSaved?.();
      }
      return true;
    },
  };
}
