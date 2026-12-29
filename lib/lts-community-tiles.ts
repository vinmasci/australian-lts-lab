import type { PublishedPathCorrection } from './path-corrections';
import { VectorTile } from '@mapbox/vector-tile';
import Pbf from 'pbf';
import { fromVectorTileJs } from 'vt-pbf';
import { applyHardSpeedRuleFloor, projectApprovedLts, isLtsVoteLevel, type LtsVoteLevel } from './lts-voting';
import { hasReviewedMinimumOverride } from './lts-minimum-override';

type ReviewedTileRatings = ReadonlyMap<string, LtsVoteLevel> & {
  minimumOverrides?: ReadonlySet<string>;
  targets?: ReadonlyMap<string, LtsVoteLevel>;
};

export function tileApprovals(dataset: string, records: Array<Record<string, unknown>>) {
  const ratings = Object.assign(new Map<string, LtsVoteLevel>(), {
    minimumOverrides: new Set<string>(), targets: new Map<string, LtsVoteLevel>(),
  });
  for (const record of records) {
    if (record.dataset !== dataset || !isLtsVoteLevel(record.approvedLts)) continue;
    if (record.status && !['current', 'carried_forward'].includes(String(record.status))) continue;
    const id = /^(?:segment:(w[1-9][0-9]*)|crossing:(n[1-9][0-9]*))$/.exec(String(record.segmentId));
    if (!id) continue;
    if (hasReviewedMinimumOverride(record)) {
      ratings.set(id[1], record.approvedLts);
      ratings.minimumOverrides.add(id[1]);
      continue;
    }
    if (id[1] && isLtsVoteLevel(record.targetLts)) ratings.targets.set(id[1], record.targetLts);
    const segment = record.segment as { maxspeed?: number; currentLts?: number } | undefined;
    const base = Number(record.baseLts ?? segment?.currentLts ?? record.approvedLts);
    // Existing crossing votes were not baked into tiles. Add the explicit
    // avoidance class without applying an unrelated road vote to a crossing.
    if (id[2] && record.approvedLts !== 4.5) continue;
    ratings.set(id[1] || id[2], base >= 4 ? projectApprovedLts(base, isLtsVoteLevel(record.targetLts) ? record.targetLts : record.approvedLts, segment?.maxspeed) : applyHardSpeedRuleFloor(base, record.approvedLts, segment?.maxspeed));
  }
  return ratings;
}

const colours: Record<LtsVoteLevel, string> = {
  1: '#16a34a', 1.5: '#06b6d4', 2: '#2563eb', 3: '#f59e0b', 4: '#dc2626', 4.5: '#7f1d1d',
};

/** Change properties, never reconstruct/simplify road geometry or join crossings. */
export function applyTileApprovals(data: Uint8Array, ratings: ReviewedTileRatings, paths: PublishedPathCorrection[] = []): Uint8Array {
  if (!ratings.size && !paths.length) return data;
  const tile = new VectorTile(new Pbf(data));
  const layer = tile.layers.lts;
  if (!layer) return data;
  const corrections = new Map(paths.map(record => [record.segment.osmId, record]));
  let changed = false;
  const features = Array.from({ length: layer.length }, (_, index) => {
    const feature = layer.feature(index);
    const p = feature.properties;
    const rating = (p.feature_kind === 'segment' && /^w[1-9][0-9]*$/.test(String(p.osm_id)))
      || (p.feature_kind === 'crossing' && /^n[1-9][0-9]*$/.test(String(p.osm_id)))
      ? ratings.get(String(p.osm_id)) : undefined;
    const correction = rating !== 4.5 && p.feature_kind === 'segment' && ['caution', 'avoid'].includes(String(p.trail_routing))
      && ['path', 'track', 'bridleway'].includes(String(p.highway)) && p.is_mtb !== true
      ? corrections.get(String(p.osm_id)) : undefined;
    if (correction) {
      const pathType = correction.pathType;
      feature.properties = { ...p, community_path_type: pathType, trail_routing: 'normal',
        trail_reason: 'Path type supplied by a signed-in AusBUG contributor.', is_ambiguous_trail: false,
        is_mtb: pathType === 'mtb', mtb_routing: pathType === 'mtb' ? 'caution' : 'normal',
      };
      if (pathType === 'walking') {
        feature.properties.feature_kind = 'dismount';
        feature.properties.bicycle = 'dismount';
        feature.properties.access_status = 'dismount';
        feature.properties.routable_walk_bike = true;
        feature.properties.colour = '#6b7280';
        feature.properties.reason = 'Community correction: walking only / dismount.';
        for (const key of ['lts', 'lts_forward', 'lts_backward']) delete feature.properties[key];
      } else if (pathType === 'mtb') {
        feature.properties.colour = '#a855f7';
        feature.properties.mtb_reason = 'Community correction: MTB trail.';
      }
      changed = true;
    }
    if (rating === undefined || correction?.pathType === 'walking') return feature;
    // Recheck against the CURRENT tile's speed, not just the saved vote snapshot.
    const speed = Math.max(Number(p.maxspeed) || 0, Number(p.official_speed_forward) || 0, Number(p.official_speed_backward) || 0);
    const base = Number(p.lts);
    if (!Number.isFinite(base)) return feature;
    const reviewedOverride = ratings.minimumOverrides?.has(String(p.osm_id)) === true;
    // Recalculate once from the approved target when the new classifier supplies
    // 1.5. Older records without a target retain their published result.
    const target = ratings.targets?.get(String(p.osm_id));
    const effective = base === 1.5 && target !== undefined && rating !== 4.5 && !reviewedOverride
      ? projectApprovedLts(base, target, speed) : rating;
    const rate = (value: number) => reviewedOverride ? rating : applyHardSpeedRuleFloor(value, effective, speed);
    const lts = rate(base);
    feature.properties = { ...feature.properties, base_lts: base, lts,
      lts_forward: rate(Number(p.lts_forward ?? base)),
      lts_backward: rate(Number(p.lts_backward ?? base)),
      ...(reviewedOverride ? { community_minimum_override: true } : {}),
      colour: colours[lts], community_lts: true,
    };
    changed = true;
    return feature;
  });
  if (!changed) return data;
  layer.feature = (index: number) => features[index];
  // vt-pbf accepts vector-tile-js objects; its DefinitelyTyped signature incorrectly names geojson-vt.
  return fromVectorTileJs(tile as unknown as Parameters<typeof fromVectorTileJs>[0]);
}
