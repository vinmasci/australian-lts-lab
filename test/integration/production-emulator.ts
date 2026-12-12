// Run only with the demo Firestore emulator. No provider credentials or real riders.
import { strict as assert } from 'node:assert';
import test from 'node:test';
import { initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { NextRequest } from 'next/server';
import { POST, PUT, GET } from '@/app/api/lts-votes/route';
import { POST as reconcile } from '@/app/api/lts-votes/reconcile/route';
import { segmentDocumentId } from '@/lib/lts-firestore';

test('opening a segment is read-only, voting and authorised reconciliation still publish', async t => {
  assert.match(process.env.FIRESTORE_EMULATOR_HOST ?? '', /^127\.0\.0\.1:\d+$/);
  assert.ok(!process.env.VERCEL);
  const projectId = 'demo-lts-rankings';
  const saved = process.env;
  process.env = { ...saved, NODE_ENV:'production', VERCEL:'1', VERCEL_ENV:'production',
    LTS_FIREBASE_PROJECT_ID:projectId, LTS_FIREBASE_SERVICE_ACCOUNT_BASE64:'fake',
    LTS_VOTE_HASH_SALT:'test-only', LTS_RECONCILE_TOKEN:'demo-reconcile' };
  t.after(()=>{ process.env=saved; });
  const app = initializeApp({projectId}, 'ausbug-lts-community');
  const db = getFirestore(app);
  const uid = 'demo-voter';
  const auth = getAuth(app);
  t.mock.method(auth,'verifyIdToken', async (token:string) => {
    assert.equal(token,'demo-vote');
    return {uid,name:'Example',email:'rider@example.invalid',email_verified:true};
  });
  const segment = { dataset:'victoria', segmentId:'demo-street', name:'Test Road', featureKind:'segment',
    currentLts:2, datasetVersion:'local:1', osmId:'w123', highway:'residential',
    geometry:{type:'LineString',coordinates:[[145,-37],[145.001,-37]]} };
  const id=segmentDocumentId(segment.dataset,segment.segmentId);
  const doc=db.doc('ltsSegments/'+id);
  const pub=db.doc('ltsPublishedSegments/'+id);
  const events=db.collection('ltsContributionEvents');
  const req=(method:string, body:unknown, token='')=>new NextRequest('http://localhost/api/lts-votes?dataset=victoria&segmentId=demo-street',
    {method,headers:token?{authorization:'Bearer '+token}:{},body:method==='GET'?undefined:JSON.stringify(body)});
  assert.equal((await PUT(req('PUT',{segment}))).status,200);
  assert.equal((await doc.get()).exists,false);
  assert.equal((await POST(req('POST',{segment,targetLts:2}))).status,401);
  for (const targetLts of [2,1.5]) {
    const result=await POST(req('POST',{segment,targetLts,ltsReason:'Synthetic road rating'},'demo-vote'));
    assert.equal(result.status,200);
    assert.equal((await pub.get()).get('targetLts'),targetLts);
    const before=(await doc.get()).updateTime;
    const publication=(await pub.get()).updateTime;
    assert.equal((await PUT(req('PUT',{segment:{...segment,datasetVersion:'old'}}))).status,200);
    assert.equal((await GET(req('GET',null))).status,200);
    assert.deepEqual((await doc.get()).updateTime,before);
    assert.deepEqual((await pub.get()).updateTime,publication);
  }
  assert.equal((await doc.collection('votes').get()).size,1);
  const snapshots=(await events.where('contributorUid','==',uid).get()).docs;
  assert.equal(snapshots.length,2);
  const payload = {dataset:'victoria',datasetVersion:'local:2',segments:[{...segment,datasetVersion:'local:2'}]};
  assert.equal((await reconcile(req('POST',payload))).status,401);
  assert.equal((await reconcile(req('POST',payload,'demo-reconcile'))).status,200);
  assert.equal((await pub.get()).get('targetLts'),1.5);
  assert.equal((await doc.get()).get('current.datasetVersion'),'local:2');
});
