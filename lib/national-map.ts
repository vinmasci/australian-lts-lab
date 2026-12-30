import regions from './aus-regions.json';
import type { LtsRelease, ReleaseDataset } from './lts-release';
import { PMTiles } from 'pmtiles';
import type { Map as MapLibreMap } from 'maplibre-gl';
import { ltsAppPath } from './client-path';

// The coverage index is derived from the OSM AU-* administrative relations.
// Each row is [tile Y, first X, last X] at z10, including a small border buffer.
const states = Object.keys(regions) as ReleaseDataset[];
const rows = new Map<number, [number, number, ReleaseDataset][]>();
for (const state of states) {
  for (const [y, first, last] of regions[state].rows) {
    if (!rows.has(y)) rows.set(y, []);
    rows.get(y)!.push([first, last, state]);
  }
}

export function regionsForBox(west: number, north: number, east: number, south: number) {
  const hits = new Set<ReleaseDataset>();
  for (let y = Math.max(0, Math.floor(north)); y <= Math.min(1023, Math.floor(south)); y++) {
    for (const [first, last, state] of rows.get(y) ?? []) {
      if (east >= first && west < last + 1) hits.add(state);
    }
  }
  return [...hits];
}

const tileX = (lng: number) => (lng + 180) * 1024 / 360;
const tileY = (lat: number) => (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) * 512;

export function regionsForTile(z: number, x: number, y: number) {
  const size = 2 ** (10 - z);
  return regionsForBox(x * size, y * size, (x + 1) * size - 1e-7, (y + 1) * size - 1e-7);
}

export function regionAt(lng: number, lat: number): ReleaseDataset | undefined {
  const x = tileX(lng), y = tileY(lat);
  const possible = regionsForBox(x, y, x, y);
  if (possible.length < 2) return possible[0];
  for (const state of possible) {
    for (const { bbox: [w,s,e,n], points } of regions[state].parts) {
      if (lng < w || lng > e || lat < s || lat > n) continue;
      let inside = false;
      for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
        const [xi,yi] = points[i], [xj,yj] = points[j];
        if ((yi > lat) !== (yj > lat) && lng < (xj-xi) * (lat-yi) / (yj-yi) + xi) inside = !inside;
      }
      if (inside) return state;
    }
  }
  return possible[0];
}

// Each archive keeps its range cache. Ordinary tiles pass through untouched.
// Tag tiles inside the overlap even if only one archive has data. A click
// near a border must use the supplying archive for ratings and corrections.
export function nationalTiles(release: LtsRelease) {
  const archives = new Map<ReleaseDataset, PMTiles>();
  return async ({ url }: { url: string }, controller: AbortController) => {
    const [z,x,y] = url.split('/').slice(-3).map(Number);
    const tiles = await Promise.all(regionsForTile(z,x,y).map(async state => {
      if (!archives.has(state)) archives.set(state, new PMTiles(release.datasets[state].archive_url));
      const tile = await archives.get(state)!.getZxy(z,x,y,controller.signal);
      return { state, data: tile?.data };
    }));
    controller.signal.throwIfAborted();
    const filled = tiles.filter(t => t.data?.byteLength);
    if (!filled.length || tiles.length === 1) return { data: filled[0]?.data ?? new ArrayBuffer(0) };
    const [{ VectorTile }, { default: Pbf }, { fromVectorTileJs }] = await Promise.all([
      import('@mapbox/vector-tile'), import('pbf'), import('vt-pbf'),
    ]);
    const layers = filled.map(({ state,data }) => ({
      state, layer: new VectorTile(new Pbf(new Uint8Array(data!))).layers.lts,
    })).filter(item => item.layer);
    if (!layers.length) return { data: new ArrayBuffer(0) };
    const unique = new Map<string, ReturnType<typeof layers[number]['layer']['feature']>>();
    const owner = new Map<string, ReleaseDataset>();
    for (const { state,layer } of layers) {
      for (let i=0; i<layer.length; i++) {
        const feature = layer.feature(i);
        const id = feature.properties.osm_id;
        const key = id ? feature.properties.feature_kind + '/' + id : state + '/' + i;
        if (owner.has(key) && owner.get(key) !== state) continue;
        owner.set(key, state);
        feature.properties.ausbug_dataset = state;
        unique.set(state + '/' + i, feature);
      }
    }
    const features = [...unique.values()];
    const layer = { name:'lts', version:2, extent:layers[0].layer.extent, length:features.length,
      feature:(i:number) => features[i] };
    const encoded = fromVectorTileJs({ layers:{ lts:layer } } as unknown as Parameters<typeof fromVectorTileJs>[0]);
    return { data: Uint8Array.from(encoded).buffer };
  };
}

export function watchCoverage(map: MapLibreMap, select: (state: ReleaseDataset) => void) {
  const cache = new Map<ReleaseDataset, Promise<GeoJSON.FeatureCollection>>();
  let visible = '', generation = 0;
  const abort = new AbortController();
  function read(state: ReleaseDataset) {
    const hit = cache.get(state);
    if (hit) return hit;
    const request = fetch(ltsAppPath('/api/lts-votes?dataset=' + state + '&approved=1'),
      { signal:abort.signal, cache:'no-store' }).then(async res => {
      if (!res.ok) throw Error('Ratings unavailable for ' + state);
      return await res.json() as GeoJSON.FeatureCollection;
    }).catch(error => { cache.delete(state); throw error; });
    cache.set(state,request);
    return request;
  }
  async function sync(force = false) {
    const {lng,lat} = map.getCenter();
    const state = regionAt(lng,lat);
    if (state) select(state);
    const b = map.getBounds();
    const needed = map.getZoom() < 7 ? [] : regionsForBox(tileX(b.getWest()),tileY(b.getNorth()),tileX(b.getEast()),tileY(b.getSouth())).sort();
    const key = needed.join('/');
    if (!force && visible === key) return;
    visible = key;
    const request = ++generation;
    const data = await Promise.allSettled(needed.map(read));
    if (request !== generation || abort.signal.aborted) return;
    const source = map.getSource('lts-approved') as import('maplibre-gl').GeoJSONSource | undefined;
    const features = data.flatMap((r,i) => r.status === 'fulfilled'
      ? r.value.features.map(f => ({ ...f, properties: { ...f.properties, ausbug_dataset: needed[i] } }))
      : []);
    if (data.some(r => r.status === 'rejected')) visible = 'retry';
    source?.setData({ type:'FeatureCollection', features });
  }
  const update = () => { void sync(); };
  map.on('moveend',update);
  update();
  return {
    refresh: async () => { cache.clear(); await sync(true); },
    stop: () => { abort.abort(); map.off('moveend',update); },
  };
}
