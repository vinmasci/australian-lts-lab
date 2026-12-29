import assert from 'node:assert/strict';
import test from 'node:test';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { fromGeojsonVt } from 'vt-pbf';
import { applyTileApprovals, tileApprovals } from '../lib/lts-community-tiles';

function fixture() {
  const features = [
    { id: 1, type: 2, geometry: [[[1, 2], [30, 80], [50, 90]]], tags: { feature_kind: 'segment', osm_id: 'w50882098', lts: 2, lts_forward: 2, lts_backward: 2, maxspeed: 50, name: 'Little Clyde Street', bicycle: 'dismount' } },
    { id: 2, type: 1, geometry: [[30, 80]], tags: { feature_kind: 'crossing', osm_id: 'w50882098', lts: 3 } },
    { id: 3, type: 2, geometry: [[[50, 90], [90, 100]]], tags: { feature_kind: 'segment', osm_id: 'w70', lts: 4, lts_forward: 4, lts_backward: 3, maxspeed: 70 } },
    { id: 4, type: 2, geometry: [[[20, 90], [90, 100]]], tags: { feature_kind: 'segment', osm_id: 'w99', lts: 2 } },
  ];
  return fromGeojsonVt({ lts: { features } } as unknown as Parameters<typeof fromGeojsonVt>[0], { version: 2, extent: 4096 });
}

test('published 4.5 is preserved in tiles and both directions without changing access or geometry', () => {
  const input = fixture();
  const before = new VectorTile(new Pbf(input)).layers.lts;
  const after = new VectorTile(new Pbf(applyTileApprovals(input, new Map([['w70', 4.5]])))).layers.lts;
  const feature = after.feature(2);
  assert.equal(feature.properties.lts, 4.5);
  assert.equal(feature.properties.lts_forward, 4.5);
  assert.equal(feature.properties.lts_backward, 4.5);
  assert.equal(feature.properties.colour, '#7f1d1d');
  assert.equal(feature.properties.bicycle, before.feature(2).properties.bicycle);
  assert.deepEqual(feature.loadGeometry(), before.feature(2).loadGeometry());
});

test('crossing exclusions match node IDs and cannot be bypassed by a walking correction', () => {
  const data = fromGeojsonVt({ lts: { features: [
    { id: 1, type: 1, geometry: [[30, 80]], tags: { feature_kind: 'crossing', osm_id: 'n70', lts: 3 } },
    { id: 2, type: 2, geometry: [[[1, 2], [30, 80]]], tags: { feature_kind: 'segment', osm_id: 'w70', highway: 'path', lts: 1, trail_routing: 'caution', is_mtb: false } },
  ] } } as unknown as Parameters<typeof fromGeojsonVt>[0]);
  const ratings = tileApprovals('victoria', [
    { dataset: 'victoria', segmentId: 'crossing:n70', approvedLts: 4.5, targetLts: 4.5, baseLts: 3, status: 'current' },
    { dataset: 'victoria', segmentId: 'segment:w70', approvedLts: 4.5, targetLts: 4.5, baseLts: 1, status: 'current' },
  ]);
  const paths = [{ pathType: 'walking', segment: { osmId: 'w70' } }] as import('@/lib/path-corrections').PublishedPathCorrection[];
  const output = new VectorTile(new Pbf(applyTileApprovals(data, ratings, paths))).layers.lts;
  assert.equal(output.feature(0).properties.lts, 4.5);
  assert.equal(output.feature(1).properties.lts, 4.5);
  assert.equal(output.feature(1).properties.feature_kind, 'segment');
  assert.equal(output.feature(1).properties.bicycle, undefined);
});

test('shared tile changes published roads, preserves geometry, crossings, access and unrated roads', () => {
  const input = fixture();
  const original = new VectorTile(new Pbf(input)).layers.lts;
  const output = new VectorTile(new Pbf(applyTileApprovals(input, new Map([['w50882098', 1.5], ['w70', 1]])))).layers.lts;
  assert.equal(output.length, original.length);
  assert.equal(output.extent, original.extent);
  for (let i = 0; i < output.length; i++) {
    assert.deepEqual(output.feature(i).loadGeometry(), original.feature(i).loadGeometry());
    assert.equal(output.feature(i).id, original.feature(i).id);
  }
  assert.equal(output.feature(0).properties.lts, 1.5);
  assert.equal(output.feature(0).properties.base_lts, 2);
  assert.equal(output.feature(0).properties.bicycle, 'dismount');
  assert.deepEqual(output.feature(1).properties, original.feature(1).properties);
  assert.equal(output.feature(2).properties.lts, 3);
  assert.equal(output.feature(2).properties.lts_backward, 3);
  assert.deepEqual(output.feature(3).properties, original.feature(3).properties);
});

test('only current published segment ratings apply, using approved rather than requested score', () => {
  const records = [
    { dataset: 'victoria', segmentId: 'segment:w50882098', approvedLts: 1, targetLts: 2, status: 'current' },
    { dataset: 'victoria', segmentId: 'segment:w2', approvedLts: 1.5, status: 'carried_forward' },
    { dataset: 'victoria', segmentId: 'segment:w3', approvedLts: 1, status: 'needs_review' },
    { dataset: 'nsw', segmentId: 'segment:w4', approvedLts: 1 },
    { dataset: 'victoria', segmentId: 'crossing:n5', approvedLts: 1 },
    { dataset: 'victoria', segmentId: 'segment:w6', approvedLts: 9 },
    { dataset: 'victoria', segmentId: 'segment:w7', approvedLts: 1, baseLts: 4, segment: { maxspeed: 70 } },
  ];
  assert.deepEqual([...tileApprovals('victoria', records)], [['w50882098', 1], ['w2', 1.5], ['w7', 3]]);
});

test('empty / nonmatching approval snapshots return byte-identical base tiles', () => {
  const data = fixture();
  assert.equal(applyTileApprovals(data, new Map()), data);
  assert.equal(applyTileApprovals(data, new Map([['w9999', 1]])), data);
});

test('an explicit reviewed exception waives the floor only for its exact current approval', () => {
  const input = fixture();
  const record = { dataset: 'victoria', segmentId: 'segment:w70', approvedLts: 1.5,
    approvedAt: '2026-10-28T04:16:20.650Z', status: 'current', baseLts: 4,
    minimumRatingOverride: { approvedLts: 1.5, approvedAt: '2026-10-28T04:16:20.650Z', reason: 'Explicit road-specific owner review' } };
  const render = (value: Record<string, unknown>) => new VectorTile(new Pbf(applyTileApprovals(input, tileApprovals('victoria', [value])))).layers.lts;
  const output = render(record);
  assert.equal(output.feature(2).properties.lts, 1.5);
  assert.equal(output.feature(2).properties.lts_forward, 1.5);
  assert.equal(output.feature(2).properties.lts_backward, 1.5);
  assert.equal(output.feature(2).properties.community_minimum_override, true);
  const original = new VectorTile(new Pbf(input)).layers.lts;
  for (let i = 0; i < output.length; i++) {
    assert.deepEqual(output.feature(i).loadGeometry(), original.feature(i).loadGeometry());
    if (i !== 2) assert.deepEqual(output.feature(i).properties, original.feature(i).properties);
  }
  for (const changed of [
    { ...record, approvedAt: 'new-approval' },
    { ...record, approvedLts: 2 },
    { ...record, status: 'carried_forward' },
    { ...record, minimumRatingOverride: undefined },
    { ...record, minimumRatingOverride: { ...record.minimumRatingOverride, reason: '' } },
  ]) assert.equal(render(changed).feature(2).properties.lts, 3);
  assert.equal(render({ ...record, status: 'needs_review' }).feature(2).properties.lts, 4);
});

test('reviewed pink paths change classification without changing geometry or unrelated roads', () => {
  const data = fromGeojsonVt({ lts: { features: [
    { id: 10, type: 2, geometry: [[[1,2],[30,80]]], tags: { feature_kind: 'segment', osm_id: 'w10', highway: 'path', lts: 1, trail_routing: 'caution', is_mtb: false } },
    { id: 11, type: 2, geometry: [[[10,2],[40,80]]], tags: { feature_kind: 'segment', osm_id: 'w11', highway: 'path', lts: 1, trail_routing: 'caution', is_mtb: false } },
    { id: 12, type: 2, geometry: [[[20,2],[50,80]]], tags: { feature_kind: 'segment', osm_id: 'w12', highway: 'path', lts: 1, trail_routing: 'caution', is_mtb: false } },
    { id: 13, type: 2, geometry: [[[30,2],[60,80]]], tags: { feature_kind: 'segment', osm_id: 'w13', highway: 'residential', lts: 2, trail_routing: 'normal' } },
  ] } } as unknown as Parameters<typeof fromGeojsonVt>[0]);
  const paths = ['cycling','walking','mtb','cycling'].map((pathType,index) => ({ pathType, segment: { osmId: `w${10+index}` }, approvedAt: 'now', osmVersion: 7 })) as import('@/lib/path-corrections').PublishedPathCorrection[];
  const original = new VectorTile(new Pbf(data)).layers.lts;
  const output = new VectorTile(new Pbf(applyTileApprovals(data, new Map(), paths))).layers.lts;
  for (let i = 0; i < 4; i++) assert.deepEqual(output.feature(i).loadGeometry(), original.feature(i).loadGeometry());
  assert.equal(output.feature(0).properties.trail_routing, 'normal');
  assert.equal(output.feature(0).properties.lts, 1);
  assert.equal(output.feature(1).properties.feature_kind, 'dismount');
  assert.equal(output.feature(1).properties.bicycle, 'dismount');
  assert.equal(output.feature(1).properties.lts, undefined);
  assert.equal(output.feature(2).properties.is_mtb, true);
  assert.deepEqual(output.feature(3).properties, original.feature(3).properties);
});

test('a new 1.5 street uses the approved choice once and preserves legacy decisions and exclusions', () => {
  const input = fromGeojsonVt({ lts: { features: [
    { id: 1, type: 2, geometry: [[[1, 2], [30, 80]]], tags: {
      feature_kind: 'segment', osm_id: 'w30', maxspeed: 30, lts: 1.5, lts_forward: 1.5, lts_backward: 1.5,
    } },
  ] } } as unknown as Parameters<typeof fromGeojsonVt>[0]);
  const original = { dataset: 'victoria', segmentId: 'segment:w30', status: 'carried_forward', baseLts: 1 };
  const result = (values: Record<string, unknown>) => {
    const record = Object.freeze({ ...original, ...values });
    const ratings = tileApprovals('victoria', [record]);
    const props = new VectorTile(new Pbf(applyTileApprovals(input, ratings))).layers.lts.feature(0).properties;
    assert.equal(props.lts_forward, props.lts);
    assert.equal(props.lts_backward, props.lts);
    return props;
  };
  for (const [targetLts, approvedLts, expected] of [
    [1, 1, 1], [1.5, 1.5, 1.5], [2, 2, 2], [3, 2, 3], [4, 3, 3], [4.5, 4.5, 4.5],
  ]) {
    const props = result({ targetLts, approvedLts });
    assert.equal(props.lts, expected);
    assert.equal(props.base_lts, 1.5);
  }
  assert.equal(result({ approvedLts: 2 }).lts, 2);
  assert.equal(result({ approvedLts: 4.5, targetLts: 1 }).lts, 4.5);
  assert.equal(result({ approvedLts: 2, targetLts: 3, status: 'needs_review' }).lts, 1.5);
  assert.equal(result({ approvedLts: 1, targetLts: 3, status: 'current', approvedAt: 'now',
    minimumRatingOverride: { approvedAt: 'now', approvedLts: 1, reason: 'Reviewed' } }).lts, 1);
});
