import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { GET, POST, PUT } from '@/app/api/lts-votes/route';
import { POST as approve } from '@/app/api/lts-votes/approve/route';
import { POST as reconcile } from '@/app/api/lts-votes/reconcile/route';
import { POST as review, GET as queue } from '@/app/api/lts-review/route';
import { GET as session } from '@/app/api/lts-review/session/route';
import { POST as dismount } from '@/app/api/dismount-reports/route';
import { POST as correct, GET as own } from '@/app/api/path-corrections/route';
import { POST as decide, GET as corrections } from '@/app/api/path-corrections/review/route';
import { firestoreConfigured, communityFirebaseApp } from '@/lib/lts-firestore';
import { communityApprovalSource } from '@/lib/lts-community-store';
import { writeVoteRecord } from '@/lib/lts-vote-store';
import { liveCommunity } from '@/lib/community-access';

const segment = { dataset: 'victoria', segmentId: 'test', name: 'Test', featureKind: 'segment',
  currentLts: 2, geometry: { type: 'LineString', coordinates: [[145,-37],[145.001,-37]] } };
function req(method: string, suffix = '') {
  return new NextRequest('https://example.invalid/api/lts-votes'+suffix, {
    method, headers: {authorization: 'Bearer mock',cookie: 'test=1','content-type':'application/json'},
    body: method === 'GET' ? undefined : JSON.stringify({segment}),
  });
}
test('only production can use community credentials, including with stale settings', async t => {
  const env = process.env;
  const original = globalThis.fetch;
  t.after(()=>{process.env = env; globalThis.fetch = original;});
  const fake = { LTS_FIREBASE_PROJECT_ID: 'cyaroutes', LTS_FIREBASE_SERVICE_ACCOUNT_BASE64: 'deliberately-invalid',
    LTS_RECONCILE_TOKEN: 'mock', BLOB_READ_WRITE_TOKEN: 'not-a-key' };
  let reads = 0;
  globalThis.fetch = async (url, init) => {
    assert.equal(String(url), 'https://ausbug.app/ltsmap/api/lts-votes?dataset=victoria&approved=1');
    assert.ok(!init?.headers && !init?.body && !init?.method);
    reads++;
    return Response.json({ type: 'FeatureCollection', features: [] });
  };
  for (const mode of ['preview','development','staging','missing','local']) {
    process.env = { ...fake, NODE_ENV: mode==='local'?'development':'production',
      ...(['local','missing'].includes(mode) ? {} : {VERCEL:'1',VERCEL_ENV:mode}) };
    assert.equal(liveCommunity(),false);
    assert.equal(firestoreConfigured(),false);
    assert.throws(()=>communityFirebaseApp(), /unavailable/);
    assert.equal(communityApprovalSource(),'public');
    for (const handler of [POST,approve,reconcile,review,decide,correct,dismount]) {
      assert.equal((await handler(req('POST'))).status,403);
    }
    assert.equal((await PUT(req('PUT'))).status,403);
    for (const handler of [queue,session,corrections,own]) assert.equal((await handler(req('GET'))).status,403);
    assert.equal((await GET(req('GET','?dataset=victoria&approved=1'))).status,200);
    delete process.env.LTS_FIREBASE_SERVICE_ACCOUNT_BASE64;
    await assert.rejects(writeVoteRecord('test',{}), /read-only/);
    assert.equal((await POST(req('POST'))).status,403);
  }
  assert.equal(reads,5);
  process.env={...fake,NODE_ENV:'production',VERCEL:'1',VERCEL_ENV:'production',VERCEL_TARGET_ENV:'staging'};
  assert.equal((await POST(req('POST'))).status,403);
  delete process.env.VERCEL_TARGET_ENV;
  assert.ok(liveCommunity() && firestoreConfigured());
  assert.equal(communityApprovalSource(),'firestore');
  // Even with invalid credentials, old clients can open the panel without a database call.
  assert.equal((await PUT(req('PUT'))).status,200);
  assert.equal((await POST(new NextRequest('https://example.invalid',{method:'POST'}))).status,401);
});

test('public previews load one overlay, one tile and one activity page without credentials', async t => {
  const {publishedCommunityApprovals} = await import('@/lib/lts-community-store');
  const {routingExclusions} = await import('@/lib/lts-routing-exclusions');
  const {GET:tile} = await import('@/app/api/lts-tiles/[dataset]/[z]/[x]/[y]/route');
  const {GET:activity} = await import('@/app/api/lts-activity/route');
  const env=process.env;
  const previousFetch=globalThis.fetch;
  t.after(()=>{process.env=env;globalThis.fetch=previousFetch;});
  process.env={NODE_ENV:'production',VERCEL:'1',VERCEL_ENV:'preview'};
  const calls: string[]=[];
  globalThis.fetch = async (url, init) => {
    assert.ok(!init?.headers && !init?.body && !init?.method);
    const path = new URL(String(url));
    assert.equal(path.origin,'https://ausbug.app');
    calls.push(path.pathname);
    if(path.pathname.endsWith('/lts-activity')) return Response.json({activity:[],nextCursor:null});
    if(path.pathname.endsWith('.pbf')) return new Response(new Uint8Array([1,2,3]));
    const features = Array.from({length:865}, (_,i)=>({
      properties:{segment_id:'segment:w'+(i+1),lts:i===0?4.5:1.5,reconciliation_status:'current'},
      geometry:segment.geometry,
    }));
    return Response.json({type:'FeatureCollection',features});
  };
  const records=await publishedCommunityApprovals('victoria');
  assert.equal(records.length,865);
  assert.equal(records[1].approvedLts,1.5);
  assert.deepEqual(routingExclusions('victoria',records).map(r=>r.segmentId),['segment:w1']);
  const result=await tile(req('GET'),{params:Promise.resolve({dataset:'victoria',z:'1',x:'1',y:'0.pbf'})});
  assert.equal(result.status,200);
  assert.deepEqual([...new Uint8Array(await result.arrayBuffer())],[1,2,3]);
  assert.equal((await activity(req('GET'))).status,200);
  assert.deepEqual(calls,['/ltsmap/api/lts-votes','/ltsmap/api/lts-tiles/victoria/1/1/0.pbf','/ltsmap/api/lts-activity']);
  globalThis.fetch=async()=>Response.json({invalid:true});
  await assert.rejects(publishedCommunityApprovals('victoria'),/invalid/);
});
