'use client';

import { useEffect, useReducer, useRef, useState } from 'react';
import { LngLatBounds, type GeoJSONSource, type Map, type MapMouseEvent } from 'maplibre-gl';
import { ChevronDown, ArrowDownUp, Loader2, Redo2, Trash2, Undo2, X } from 'lucide-react';
import { regionAt } from '@/lib/national-map';
import { ltsAppPath } from '@/lib/client-path';
import { LTS_ROUTE_PROFILES, type LtsRoutingProfile } from '@/lib/lts-route-profiles';
import { LTS_VOTE_COLOURS } from '@/lib/lts-voting';
import { routeHistoryReducer, initialRouteHistory, MAX_ROUTE_POINTS } from '@/lib/route-history';

type Coordinate = [number, number];
type RouteResult = {
  route: GeoJSON.LineString;
  segments: GeoJSON.FeatureCollection<GeoJSON.LineString>;
  summary: {
    distance_m: number; time_ms: number; percentage_by_lts: Record<string, number>;
    known_unsealed_distance_m: number; mtb_caution_distance_m: number;
    walking_distance_m: number; walking_percentage: number;
    unrated_distance_m: number; unrated_percentage: number;
  };

};
const EMPTY: GeoJSON.FeatureCollection = { type: 'FeatureCollection', features: [] };
const LAYERS = ['planner-waypoint-labels', 'planner-waypoints', 'planner-route', 'planner-route-casing'];
const SOURCES = ['planner-points', 'planner-primary'];
const distance = (metres: number) => metres < 1000 ? `${Math.round(metres)} m` : `${(metres / 1000).toFixed(1)} km`;
const duration = (milliseconds: number) => {
  const minutes = Math.max(1, Math.round(milliseconds / 60000));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} hr ${minutes % 60} min`;
};
function setData(map: Map | null, id: string, data: GeoJSON.GeoJSON) {
  if (map?.getStyle()) (map.getSource(id) as GeoJSONSource | undefined)?.setData(data);
}

export function RoutePlanner({ map, open, onClose }: {
  map: Map | null; open: boolean; onClose: () => void;
}) {
  const [history, dispatch] = useReducer(routeHistoryReducer, initialRouteHistory);
  const points = history.snapshots[history.index];
  const [allowGravel, setAllowGravel] = useState(true);
  const [profile, setProfile] = useState<LtsRoutingProfile>('cyalts');
  const activeProfile = LTS_ROUTE_PROFILES[profile];
  const [result, setResult] = useState<RouteResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded,setExpanded] = useState(false);
  const fitNextResult = useRef(false);
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!map?.getStyle()) return;
    for (const id of SOURCES) map.addSource(id, { type: 'geojson', data: EMPTY });
    map.addLayer({ id: 'planner-route-casing', type: 'line', source: 'planner-primary',
      layout: { 'line-join': 'round', 'line-cap': 'round' }, paint: { 'line-color': ['case', ['==', ['get', 'requires_walking'], true], '#559cf8', '#fff'], 'line-width': 9 } });
    map.addLayer({ id: 'planner-route', type: 'line', source: 'planner-primary',
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-width': 5, 'line-color': ['case', ['==', ['get', 'requires_walking'], true], '#8fa3b8', ['match', ['to-string', ['get', 'lts']],
        '1', LTS_VOTE_COLOURS[1], '1.5', LTS_VOTE_COLOURS[1.5], '2', LTS_VOTE_COLOURS[2],
        '3', LTS_VOTE_COLOURS[3], '4', LTS_VOTE_COLOURS[4], '4.5', LTS_VOTE_COLOURS[4.5], '#5d696c']] } });
    map.addLayer({ id: 'planner-waypoints', type: 'circle', source: 'planner-points', paint: {
      'circle-radius': 13, 'circle-color': '#293c32', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3,
    } });
    map.addLayer({ id: 'planner-waypoint-labels', type: 'symbol', source: 'planner-points', layout: {
      'text-field': ['get', 'label'], 'text-font': ['Noto Sans Regular'], 'text-size': 13, 'text-allow-overlap': true,
    }, paint: { 'text-color': '#fff' } });
    return () => {
      if (!map.getStyle()) return;
      for (const id of LAYERS) if (map.getLayer(id)) map.removeLayer(id);
      for (const id of SOURCES) if (map.getSource(id)) map.removeSource(id);
    };
  }, [map]);

  useEffect(() => {
    if (!map || !open) return;
    const zoomEnabled = map.doubleClickZoom.isEnabled();
    map.doubleClickZoom.disable();
    map.getCanvas().style.cursor = 'crosshair';
    const addPoint = (event: MapMouseEvent) => {
      // A double-click's second click must not add an identical extra waypoint.
      if (event.originalEvent.detail > 1) return;
      setExpanded(false);
      fitNextResult.current = true;
      dispatch({ type: 'add', point: [event.lngLat.lng, event.lngLat.lat] });
    };
    map.on('click', addPoint);
    return () => {
      map.off('click', addPoint);
      if (map.getStyle()) {
        map.getCanvas().style.cursor = '';
        if (zoomEnabled) map.doubleClickZoom.enable();
      }
    };
  }, [map, open]);

  useEffect(() => {
    setData(map, 'planner-points', { type: 'FeatureCollection', features: points.map((point, index) => ({
      type: 'Feature', geometry: { type: 'Point', coordinates: point }, properties: { label: String.fromCharCode(65 + index) },
    })) });
  }, [map, points]);

  useEffect(() => {
    const abort = new AbortController();
    setData(map, 'planner-primary', EMPTY);
    const regions = points.map(([lng,lat]) => regionAt(lng,lat));
    const problem = regions.includes(undefined) ? 'Choose stops on roads or paths within Australia.'
      : regions.some(region => region !== regions[0]) ? 'The map spans state borders. For directions, plan each side of the border separately.' : null;
    const ready = !!map && points.length >= 2 && !problem;
    queueMicrotask(() => {
      if (abort.signal.aborted) return;
      setResult(null);
      setError(points.length >= 2 ? problem : null);
      setLoading(ready);
    });
    if (!ready || !map) return () => abort.abort();
    // Debounce quick waypoint edits; cancelled responses cannot replace a newer route.
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(ltsAppPath('/api/lts-route'), {
          method: 'POST', headers: { 'Content-Type': 'application/json' }, signal: abort.signal,
          body: JSON.stringify({ points, dataset: regions[0], profile, allow_gravel: allowGravel }),
        });
        const data = await response.json();
        if (!response.ok || !data.route || !data.segments || !data.summary) throw new Error(data.error || 'Unable to plan this route. Try moving a waypoint closer to a road or path.');
        if (abort.signal.aborted) return;
        setResult(data);
        if (fitNextResult.current) {
          const coordinates = data.route.coordinates as Coordinate[];
          const bounds = coordinates.reduce((value, point) => value.extend(point), new LngLatBounds(coordinates[0], coordinates[0]));
          const panel = panelRef.current?.getBoundingClientRect();
          const {clientWidth:w, clientHeight:h} = map.getContainer();
          const padding = { left: 45, right: 80, top: 48, bottom: 48 };
          const side = w >= 768 || (w>=540 && w>h);
          if (panel && side) padding.left = Math.round(panel.right) + 35;
          if (panel && !side) {
            padding.top = Math.min(h - 180, Math.round(panel.bottom) + 28);
            padding.bottom = 64;
          }
          map.fitBounds(bounds, { padding, maxZoom: 16, duration: 450 });
          fitNextResult.current = false;
        }
      } catch (caught) {
        if (!abort.signal.aborted) setError(caught instanceof Error ? caught.message : 'Unable to plan this route. Please try again.');
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    }, 250);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [map, points, allowGravel, profile]);

  useEffect(() => {
    setData(map, 'planner-primary', result?.segments ?? EMPTY);
  }, [map, result]);

  useEffect(() => {
    if (open) panelRef.current?.querySelector<HTMLButtonElement>('[aria-label="Close route planner"]')?.focus({ preventScroll: true });
  }, [open]);

  return <>
    {result && <div className="lts-surface lts-route-map-key" role="group" aria-label="Route line legend">
      <span><i className="lts-key-cycling" />Cycling · LTS colours</span>
      {result.summary.walking_distance_m > 0 && <span><i className="lts-key-walking" />Footpath · walk bike</span>}
      {result.summary.unrated_distance_m > 0 && <span><i className="lts-key-unrated" />Cycling · LTS unavailable</span>}
    </div>}
    {open && <aside ref={panelRef} data-expanded={expanded} className="lts-surface lts-tool-panel lts-panel-open lts-route-planner" aria-label="Route planner" onKeyDown={event => { if (event.key === 'Escape') onClose(); }}>
    <div className="lts-panel-heading">
      <h2 className="route-title">Plan a route</h2>
      <button className="route-fold" type="button" aria-label="Route settings and stops" aria-expanded={expanded} onClick={()=>setExpanded(!expanded)}>
        <span><strong>{result ? distance(result.summary.distance_m) + ' · ' + duration(result.summary.time_ms) : loading ? 'Finding a route…' : error ? 'Check your stops' : points.length ? 'Tap your destination' : 'Tap your start point'}</strong>
        <small>{activeProfile.label}{result?.summary.walking_distance_m ? ' · Includes walking' : expanded ? ' · Hide options' : ' · Options'}</small></span>
        <ChevronDown size={18}/>
      </button><button type="button" onClick={onClose} aria-label="Close route planner"><X size={20} /></button></div>
    {error && <p className="route-compact-error">{error}</p>}
    <div className="lts-panel-body">
      <div className="lts-route-profile"><label htmlFor="lts-route-profile">Ride style</label><select id="lts-route-profile" value={profile} onChange={event => { fitNextResult.current = true; setProfile(event.target.value as LtsRoutingProfile); }}>{Object.entries(LTS_ROUTE_PROFILES).map(([key, value]) => <option key={key} value={key}>{value.label}</option>)}</select><p>{activeProfile.description}</p></div>
      <div aria-live="polite" aria-atomic="true" aria-busy={loading}>
        {loading && <p className="lts-route-status"><Loader2 size={18} className="animate-spin" />Calculating your route…</p>}
        {error && <p className="lts-route-error" role="alert">{error}</p>}
        {result && <section className="lts-route-result" aria-label="Planned route">
          <div className="lts-route-result-heading"><h3>{activeProfile.label} route</h3><span>Cycling sections by LTS</span></div>
          <div className="lts-route-totals"><strong>{distance(result.summary.distance_m)}</strong><span>About {duration(result.summary.time_ms)}</span></div>
          {result.summary.walking_distance_m > 0 && <p className="lts-route-walking-summary"><i className="lts-key-walking" aria-hidden="true" /><span><strong>{distance(result.summary.walking_distance_m)} on foot</strong> · Walk your bike on the grey sections.</span></p>}
          <details className="lts-disclosure"><summary>Route details</summary>
            <div className="lts-route-breakdown">{Object.entries(result.summary.percentage_by_lts).filter(([, percent]) => percent > 0).map(([level, percent]) => <div key={level}><span><i style={{ background: LTS_VOTE_COLOURS[Number(level) as keyof typeof LTS_VOTE_COLOURS] ?? '#5d696c' }} />LTS {level}</span><strong>{percent}%</strong></div>)}</div>
            {result.summary.walking_distance_m > 0 && <div className="lts-route-breakdown"><div><span><i className="lts-key-walking" />Walking connection</span><strong>{result.summary.walking_percentage}%</strong></div></div>}
            {result.summary.unrated_distance_m > 0 && <p className="lts-route-note">LTS unavailable for {distance(result.summary.unrated_distance_m)} of cycling links.</p>}
            {result.summary.known_unsealed_distance_m > 0 && <p className="lts-route-note">Known unsealed surface: {distance(result.summary.known_unsealed_distance_m)}.</p>}
            {result.summary.mtb_caution_distance_m > 0 && <p className="lts-route-note">Trail sections needing extra care: {distance(result.summary.mtb_caution_distance_m)}.</p>}
            <p className="lts-route-note">Travel time is an estimate. Check local conditions and signs before riding.</p>
          </details>
        </section>}
      </div>
      <div className="lts-route-intro"><p>{points.length === 0 ? 'Tap the map to set your start and destination.' : points.length === 1 ? 'Tap the map to choose your destination.' : 'Tap to add a stop. Close the panel to inspect roads.'}</p></div>
      <div className="lts-route-actions" aria-label="Edit route">
        <button type="button" disabled={history.index === 0} onClick={() => dispatch({ type: 'undo' })} aria-label="Undo waypoint change" title="Undo"><Undo2 size={18} /><span>Undo</span></button>
        <button type="button" disabled={history.index === history.snapshots.length - 1} onClick={() => dispatch({ type: 'redo' })} aria-label="Redo waypoint change" title="Redo"><Redo2 size={18} /><span>Redo</span></button>
        <button type="button" disabled={points.length < 2} onClick={() => dispatch({ type: 'reverse' })} aria-label="Reverse route" title="Reverse route"><ArrowDownUp size={18} /><span>Reverse</span></button>
        <button type="button" disabled={!points.length} onClick={() => dispatch({ type: 'clear' })} aria-label="Clear route" title="Clear route"><Trash2 size={18} /><span>Clear</span></button>
      </div>
      {points.length > 0 && <ol className="lts-route-stops" aria-label="Route waypoints">{points.map((point, index) => <li key={`${index}-${point.join(',')}`}>
        <span className="lts-waypoint-letter">{String.fromCharCode(65 + index)}</span>
        <div><strong>{index === 0 ? 'Start' : index === points.length - 1 ? 'Destination' : `Stop ${index}`}</strong><span>{point[1].toFixed(5)}, {point[0].toFixed(5)}</span></div>
        <button type="button" aria-label={`Remove waypoint ${String.fromCharCode(65 + index)}`} onClick={() => dispatch({ type: 'remove', index })}><X size={17} /></button>
      </li>)}</ol>}
      {points.length === MAX_ROUTE_POINTS && <p className="lts-route-note">26 waypoints selected. Remove a stop to add another.</p>}
      <details className="lts-disclosure"><summary>Routing options</summary><label className="lts-route-option"><input type="checkbox" checked={allowGravel} onChange={event => setAllowGravel(event.target.checked)} /><span>Allow gravel and unsealed paths</span></label><p className="lts-route-note">{profile === 'cyalts' ? 'Low Stress excludes approved LTS 4.5 links, even for a short connection.' : 'This profile follows its cycling preferences and can include higher-stress links.'} Surface suitability is assessed separately from traffic stress.</p></details>
    </div>
  </aside>}
  </>;
}
