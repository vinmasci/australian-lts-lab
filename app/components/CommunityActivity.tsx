'use client';

import { useEffect, useRef, useState } from 'react';
import { RefreshCw, MapPin, X } from 'lucide-react';
import { ltsAppPath } from '@/lib/client-path';
import { groupRoadActivity, type Activity } from '@/lib/lts-activity-groups';

const colours: Record<number, string> = { 1: '#16a34a', 1.5: '#06b6d4', 2: '#2563eb', 3: '#f59e0b', 4: '#dc2626', 4.5: '#7f1d1d' };

function Score({ value }: { value: number | null }) {
  return <span className="inline-flex items-center gap-1.5 text-xs font-bold"><span className="h-3 w-3 rounded-sm" style={{ backgroundColor: value === null ? '#94a3b8' : colours[value] }} />{value === null ? 'Unknown' : `LTS ${value}`}</span>;
}

export function CommunityActivity({ onShowRoad, onClose }: {
  onShowRoad: (dataset: string, center: [number, number]) => void;
  onClose: () => void;
}) {
  const request = useRef<AbortController | null>(null);
  const [items, setItems] = useState<Activity[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => void load(), 0);
    return () => { clearTimeout(timer); request.current?.abort(); };
  }, []);

  async function load(next?: string) {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError('');
    try {
      const response = await fetch(ltsAppPath(`/api/lts-activity${next ? `?cursor=${encodeURIComponent(next)}` : ''}`), { cache: 'no-store', signal: controller.signal });
      if (!response.ok) throw new Error('Community activity could not be loaded. Please try again.');
      const data = await response.json() as { activity: Activity[]; nextCursor: string | null };
      if (controller.signal.aborted) return;
      setItems(previous => next ? [...previous, ...data.activity.filter(item => !previous.some(old => old.id === item.id))] : data.activity);
      setCursor(data.nextCursor);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure instanceof Error ? failure.message : 'Activity unavailable.');
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <aside className="community-feed lts-surface" aria-labelledby="community-activity-title">
        <header className="lts-panel-heading">
          <h2 id="community-activity-title">Community activity</h2>
          <button type="button" aria-label="Refresh activity" title="Refresh activity" disabled={loading} onClick={() => void load()}><RefreshCw size={17} className={loading?'animate-spin':''}/></button>
          <button type="button" aria-label="Close community activity" onClick={onClose}><X size={20}/></button>
        </header>
        <div className="activity-body">
          <p className="feed-caption">Recent contributions across Australia. Tap a road to see it on the map.</p>
          {error && <p role="alert" className="mb-4 text-red-700">{error}</p>}
          {!loading && !error && !items.length && <p>No public community activity yet.</p>}
          <ul className="feed-list">
            {groupRoadActivity(items).map(group => {
              const first = group[0];
              const changes = new Map<string, { item: Activity; count: number }>();
              const votes = new Map<string, { vote: Activity['contributions'][number]; segments: Set<string> }>();
              for (const item of group) {
                const key = `${item.status}/${item.baseLts}/${item.lts}`;
                const change = changes.get(key);
                if (change) change.count++;
                else changes.set(key, { item, count: 1 });
                for (const vote of item.contributions) {
                  const key = JSON.stringify([vote.contributorName, vote.targetLts, vote.ltsReason, vote.observation]);
                  const existing = votes.get(key);
                  if (existing) existing.segments.add(item.id);
                  else votes.set(key, { vote, segments: new Set([item.id]) });
                }
              }
              return <li key={`${first.dataset}/${first.id}`} className="feed-entry">
                  <button type="button" className="feed-road"
                    disabled={!first.center}
                    aria-label={first.center ? `Show ${first.name} on map` : `${first.name}: location unavailable`}
                    onClick={() => { if (first.center) { onShowRoad(first.dataset, first.center); } }}>
                    <span className="feed-name">{first.center && <MapPin size={17} strokeWidth={2.5}/>}<strong>{first.name}</strong></span>
                    <span className="mt-1 block text-xs"><span className="capitalize">{['nsw','act'].includes(first.dataset) ? first.dataset.toUpperCase() : first.dataset.replaceAll('_', ' ')}</span> · <time dateTime={first.updatedAt}>{new Date(first.updatedAt).toLocaleString('en-AU', { dateStyle: 'medium', timeStyle: 'short' })}</time></span>
                    <span className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                      {[...changes].map(([key, { item, count }]) => <span key={key} className="inline-flex items-center gap-1.5 text-xs">
                        {item.status === 'published' ? <><Score value={item.baseLts} />{item.baseLts === item.lts ? <span>retained</span> : <><span aria-label="changed to">→</span><Score value={item.lts} /></>}</> : <span>Awaiting review</span>}
                        {group.length > 1 && <span>({count})</span>}
                      </span>)}
                    </span>
                  </button>
                <details className="feed-details">
                  <summary className="cursor-pointer text-xs font-semibold">Votes and {group.length === 1 ? 'segment' : group.length + ' segments'}</summary>
                  <div className="space-y-3 border-t p-3 text-sm">
                    {[...votes].map(([key, { vote, segments }]) => <div key={key}>
                      <p className="text-xs font-bold">{vote.contributorName}{vote.targetLts !== null ? ` · voted LTS ${vote.targetLts}` : ''}{segments.size > 1 ? ` · ${segments.size} segments` : ''}</p>
                      {vote.ltsReason && <p className="mt-1 whitespace-pre-wrap text-xs">{vote.ltsReason}</p>}
                      {vote.observation && vote.observation !== vote.ltsReason && <p className="mt-1 whitespace-pre-wrap text-xs">{vote.observation}</p>}
                    </div>)}
                    {!votes.size && <p className="text-xs">No public voter details available.</p>}
                    <details><summary className="cursor-pointer text-xs font-semibold">Show segments on map</summary>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {group.map((item, index) => item.center && <button key={item.id} type="button" className="rounded-lg border px-3 py-2 text-xs" onClick={() => { onShowRoad(item.dataset, item.center!); }}>{group.length === 1 ? 'Show on map' : `Show segment ${index + 1}`}</button>)}
                    </div></details>
                  </div>
                </details>
              </li>;
            })}
          </ul>
          {loading && <p role="status" className="mt-4">Loading community activity…</p>}
          {cursor && <button type="button" className="feed-more" disabled={loading} onClick={() => void load(cursor)}>Load older roads</button>}
          <p className="feed-caption">Scores show the current published result. Earlier edits may differ.</p>
        </div>
    </aside>;
}
