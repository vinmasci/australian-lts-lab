import type { MapGeoJSONFeature } from 'maplibre-gl';

type XY = { x:number; y:number };
type Hit = Pick<MapGeoJSONFeature,'geometry'>;

// Rank close road fragments by distance on screen. Draw order alone can favour
// a side lane crossing a street or a hidden endpoint in the same hit box.
export function closestRoads<T extends Hit>(hits:T[], at:XY, project:(lngLat:[number,number])=>XY):T[] {
  if (hits.length < 2) return hits;
  return hits.map(hit=>{
    const g=hit.geometry;
    const lines=g.type==='LineString'?[g.coordinates]:g.type==='MultiLineString'?g.coordinates:[];
    let best=Infinity;
    for (const line of lines) {
      let a: XY | undefined;
      for (const [x,y] of line) {
        const b=project([x,y]);
        if (a) {
          const dx=b.x-a.x,dy=b.y-a.y;
          const t=Math.min(1,Math.max(0,((at.x-a.x)*dx+(at.y-a.y)*dy)/(dx*dx+dy*dy||1)));
          best=Math.min(best,Math.hypot(at.x-a.x-t*dx,at.y-a.y-t*dy));
        }
        a=b;
      }
    }
    if (g.type==='Point') {
      const pt=project([g.coordinates[0],g.coordinates[1]]);
      best=Math.hypot(at.x-pt.x,at.y-pt.y);
    }
    return {hit,best};
  }).sort((a,b)=>a.best-b.best).map(({hit})=>hit);
}
