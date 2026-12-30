import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import type { Auth, User } from 'firebase/auth';
import { createContributionSession } from '../lib/contribution-session';

function client() {
  let notify: ((user: User | null) => void) | undefined;
  let subscribed = false;
  const auth = {
    onAuthStateChanged(listener: (user: User | null) => void) {
      subscribed = true;
      notify = listener;
      return () => { subscribed = false; };
    },
  } as Auth;
  return {
    auth, subscribed: () => subscribed,
    // Include already queued callbacks that can arrive after unsubscribe.
    deliver: (uid: string | null) => notify?.(uid ? { uid } as User : null),
  };
}

function setup() {
  const saved = client();
  const tab = client();
  const session = createContributionSession(saved.auth, () => tab.auth, { delayMs: 0 });
  session.subscribe(() => {});
  return { saved, tab, session };
}

test('normal account restoration never opens a second session', async () => {
  const { saved, tab, session } = setup();
  assert.equal(session.beginSignIn(saved.auth), false);
  saved.deliver('rider');
  await wait(5);
  assert.equal(tab.subscribed(), false);
  assert.equal(session.getSnapshot().user?.uid, 'rider');
  assert.equal(session.beginSignIn(saved.auth), false);
});

test('an unused fallback yields to the saved account, even after a delayed event', async () => {
  const { saved, tab, session } = setup();
  await wait(5);
  assert.equal(session.getSnapshot().authReady, false);
  tab.deliver(null);
  assert.equal(session.getSnapshot().auth, tab.auth);
  saved.deliver('saved');
  tab.deliver(null);
  assert.equal(session.getSnapshot().user?.uid, 'saved');
  assert.equal(session.beginSignIn(tab.auth), false);
  assert.equal(tab.subscribed(), false);
});

test('a late saved account cannot replace a chosen tab identity or undo sign-out', async () => {
  const { saved, tab, session } = setup();
  await wait(5);
  tab.deliver(null);
  assert.equal(session.getSnapshot().user, null);
  assert.equal(session.beginSignIn(tab.auth), true);
  assert.equal(saved.subscribed(), false);
  saved.deliver('previous');
  assert.equal(session.getSnapshot().user, null);
  tab.deliver('chosen');
  saved.deliver('previous');
  assert.equal(session.getSnapshot().user?.uid, 'chosen');
  tab.deliver(null);
  saved.deliver('previous');
  assert.equal(session.getSnapshot().user, null);
  assert.equal(session.getSnapshot().auth, tab.auth);
});

test('a stalled popup helper cannot block email or replace a chosen email session', async () => {
  const saved = client();
  const popup = client();
  const email = client();
  const session = createContributionSession(saved.auth, warm => warm ? popup.auth : email.auth, { delayMs: 0, popupWaitMs: 0 });
  session.subscribe(() => {});
  await wait(0); // Saved session times out.
  await wait(0); // Popup preparation times out on the next turn.
  assert.equal(popup.subscribed(), false);
  email.deliver(null);
  assert.equal(session.beginSignIn(email.auth), true);
  popup.deliver('late');
  saved.deliver('saved');
  email.deliver('chosen');
  assert.equal(session.getSnapshot().user?.uid, 'chosen');
  assert.equal(session.getSnapshot().auth, email.auth);
});

test('only a successful recovery login selects the store for later visits', async () => {
  const saved = client();
  const recovery = client();
  const remembered: Auth[] = [];
  const session = createContributionSession(saved.auth, () => recovery.auth, {
    delayMs: 0,
    rememberRecovery: auth => remembered.push(auth),
  });
  session.subscribe(() => {});
  await wait(0);
  recovery.deliver(null);
  assert.equal(session.beginSignIn(recovery.auth), true);
  saved.deliver('old');
  recovery.deliver(null);
  assert.deepEqual(remembered, []);
  recovery.deliver('chosen');
  recovery.deliver(null);
  assert.deepEqual(remembered, [recovery.auth]);
});
