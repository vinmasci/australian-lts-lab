import { test } from 'node:test';
import assert from 'node:assert/strict';
import { regionAt, regionsForTile } from '../lib/national-map';

test('AusBUG locates capitals and neighbouring towns without a state selector', () => {
  const cases: [number,number,string][] = [
    [144.966,-37.766,'victoria'],[151.21,-33.87,'nsw'],[153.03,-27.47,'queensland'],
    [115.86,-31.95,'western_australia'],[138.6,-34.93,'south_australia'],
    [149.13,-35.28,'act'],[147.33,-42.88,'tasmania'],[130.85,-12.46,'northern_territory'],
    [149.23,-35.35,'nsw'],[146.92,-36.08,'nsw'],[146.89,-36.12,'victoria'],
    [153.54,-28.17,'queensland'],[153.54,-28.18,'nsw'],[153.53,-28.16,'queensland']
  ];
  for (const [x,y,state] of cases) assert.equal(regionAt(x,y),state, String([x,y]));
  assert.equal(regionAt(0,0),undefined);
});
test('Inland and coastal city tiles request only their own archive, border tiles can draw both', () => {
  const at=(x:number,y:number) => regionsForTile(14,Math.floor((x+180)/360*16384),
    Math.floor((1-Math.asinh(Math.tan(y*Math.PI/180))/Math.PI)*8192)).sort();
  assert.deepEqual(at(144.966,-37.766),['victoria']);
  assert.deepEqual(at(151.21,-33.87),['nsw']);
  assert.deepEqual(at(146.91,-36.10),['nsw','victoria']);
  assert.deepEqual(at(149.2,-35.34),['act','nsw']);
  assert.deepEqual(at(134,-43),[]);
});

import { closestRoads } from '../lib/map-picking';

test('A tap selects the nearest line across segments and repeated points', () => {
  const projection=([x,y]:[number,number])=>({x,y});
  const lane={geometry:{type:'LineString' as const,coordinates:[[5,5],[5,5],[5,15]]}};
  const street={geometry:{type:'MultiLineString' as const,coordinates:[[[0,0],[10,0]],[[10,0],[20,10]]]}};
  assert.equal(closestRoads([lane,street],{x:5,y:1},projection)[0],street);
  assert.equal(closestRoads([street,lane],{x:5,y:6},projection)[0],lane);
});

import { watchCoverage, nationalTiles } from '../lib/national-map';
import type { LtsRelease } from '../lib/lts-release';
import { PMTiles } from 'pmtiles';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { fromGeojsonVt } from 'vt-pbf';

test('A Victorian road in a border tile retains its archive even with no NSW data', async t => {
  const tile = fromGeojsonVt({lts:{features:[{
    type:2,geometry:[[[1,10],[120,20]]],tags:{feature_kind:'segment',osm_id:'w888',lts:1.5},
  }]}} as unknown as Parameters<typeof fromGeojsonVt>[0]);
  t.mock.method(PMTiles.prototype,'getZxy',async function(this:PMTiles) {
    return this.source.getKey().endsWith('victoria') ? {data:Uint8Array.from(tile).buffer} : undefined;
  });
  const datasets = Object.fromEntries(['nsw','victoria'].map(id=>[id,{archive_url:'https://example.invalid/'+id}]));
  const fetchTile = nationalTiles({datasets} as unknown as LtsRelease);
  const x=Math.floor((146.91+180)/360*16384),y=Math.floor((1-Math.asinh(Math.tan(-36.1*Math.PI/180))/Math.PI)*8192);
  const {data}=await fetchTile({url:'ausbug://tiles/14/'+x+'/'+y},new AbortController());
  const feature=new VectorTile(new Pbf(new Uint8Array(data))).layers.lts.feature(0);
  assert.equal(feature.properties.ausbug_dataset,'victoria');
  assert.equal(feature.properties.lts,1.5);
});

test('Panning across the border preserves the owning dataset on each published rating', async t => {
  const result: string[] = [];
  t.mock.method(globalThis,'fetch',async()=>Response.json({type:'FeatureCollection',features:[
    {type:'Feature',properties:{segment_id:'segment:w1'},geometry:null},
  ]}));
  const map={
    getCenter:()=>({lng:146.91,lat:-36.1}),getZoom:()=>14,
    getBounds:()=>({getWest:()=>146.90,getEast:()=>146.92,getNorth:()=>-36.08,getSouth:()=>-36.12}),
    on:()=>{},off:()=>{},getSource:()=>({setData:(d:GeoJSON.FeatureCollection)=>{
      result.push(...d.features.map(f=>f.properties?.ausbug_dataset));
    }}),
  };
  const coverage=watchCoverage(map as unknown as Parameters<typeof watchCoverage>[0],()=>{});
  try {await coverage.refresh();assert.deepEqual(result.sort(),['nsw','victoria']);}
  finally {coverage.stop();}
});
