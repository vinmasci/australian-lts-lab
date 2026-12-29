import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import { isLtsVoteLevel, projectApprovedLts, currentApprovalBase } from '@/lib/lts-voting';
import * as voting from '@/lib/lts-voting';
import { hasReviewedMinimumOverride } from '@/lib/lts-minimum-override';

// Exercise the actual route validators without authenticating or writing votes.
function validator(file: string, end: string) {
  const source = readFileSync(new URL(file, import.meta.url), 'utf8');
  const start = source.indexOf('const DATASETS');
  assert.ok(start >= 0 && source.indexOf(end, start) > start);
  const code = ts.transpileModule(source.slice(start, source.indexOf(end, start)),
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = vm.createContext({ isLtsVoteLevel });
  vm.runInContext(code, context);
  return context.validSegment as (segment: unknown, dataset?: string) => boolean;
}
const segment = (level: unknown) => ({ dataset: 'victoria', segmentId: 'segment:w123', name: 'Test Street',
  featureKind: 'segment', currentLts: level, osmId: 'w123',
  geometry: { type: 'MultiLineString', coordinates: [[[145,-37],[145.001,-37]]] } });
for (const [file, end] of [
  ['../app/api/lts-votes/route.ts', 'async function summary'],
  ['../app/api/lts-votes/reconcile/route.ts', 'export async function POST'],
]) {
  test(`${file} accepts every supported base rating including 1.5`, () => {
    const validate = validator(file, end);
    for (const level of [1,1.5,2,3,4,4.5]) assert.equal(validate(segment(level), 'victoria'), true);
    for (const level of [0,1.2,2.5,5,NaN,Infinity,'1.5',null]) assert.equal(validate(segment(level), 'victoria'), false);
  });
}
test('votes from a 1.5 base preserve all three intended results', () => {
  for (const target of [1,1.5,2] as const) assert.equal(projectApprovedLts(1.5,target),target);
});

test('an updated street counts the latest vote per rider and keeps the decision and history intact', async () => {
  const road = { ...segment(1.5), currentLts: 1.5, classifierVersion: 'au-lts-v0.7-rural-unsealed-30kmh',
    maxspeed: 30, geometry: { type: 'LineString' as const, coordinates: [[145,-37],[145.001,-37]] } };
  const previous = { ...road, currentLts: 1, classifierVersion: 'au-lts-v0.6-rural-unsealed' };
  const approval = { segment: road, status: 'carried_forward', baseLts: 1, approvedLts: 2, targetLts: 3 };
  const votes = [
    { voterKey: 'a', targetLts: 1, updatedAt: '2026-12-01' },
    { voterKey: 'a', targetLts: 3, updatedAt: '2026-12-02' },
    { voterKey: 'b', targetLts: 2, updatedAt: '2026-12-03' },
  ].map(vote => ({ ...vote, ...previous, segment: previous, rideability: 2, note: 'Smooth' }));
  const before = JSON.stringify({ votes, approval });
  const source = readFileSync(new URL('../app/api/lts-votes/route.ts', import.meta.url), 'utf8');
  const code = ts.transpileModule(source.slice(source.indexOf('async function summary'), source.indexOf('export async function GET')),
    { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
  const context = vm.createContext({ ...voting, hasReviewedMinimumOverride, communityVotes: async () => votes,
    communityApproval: async () => approval, communityModerationStatus: async () => 'approved' });
  vm.runInContext(code, context);
  const result = await context.summary(road.dataset, road.segmentId);
  assert.equal(result.total, 2);
  assert.equal(result.counts['1'], 0);
  assert.equal(result.counts['2'], 1);
  assert.equal(result.counts['3'], 1);
  assert.equal(result.leadingTarget, 3);
  assert.equal(result.projectedLts, 3);
  assert.equal(result.approval.approvedLts, 3);
  assert.equal(result.rideabilityTotal, 2);
  assert.equal(result.publicContributions.length, 2);
  assert.equal(JSON.stringify({ votes, approval }), before);
  assert.equal(currentApprovalBase({ ...approval, status: 'needs_review' }), 1);
  assert.equal(currentApprovalBase({ ...approval, segment: previous }), 1);
  assert.equal(currentApprovalBase({ ...approval, baseLts: 4 }), 4);
});

test('default map and display controls both include fractional base streets', () => {
  const map = readFileSync(new URL('../app/components/LtsMap.tsx', import.meta.url), 'utf8');
  assert.match(map, /const LTS_LEVELS = \[1, 1\.5,/);
  assert.match(map, /visibleLts, setVisibleLts\].*new Set\(LTS_LEVELS\)/);
  assert.match(map, /LTS_LEVELS\.map\(level => <label key=\{level\}>/);
});
