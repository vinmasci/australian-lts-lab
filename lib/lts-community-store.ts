import { isLtsVoteLevel } from './lts-voting';
import { readOnlyCommunity } from './community-access';
import 'server-only';

import { approvalSource } from './lts-approval-source';

import { createHash } from 'node:crypto';
import {
  firestoreConfigured,
  listPublishedApprovals,
  listFirestoreReviewItems,
  readFirestoreApproval,
  readFirestoreModerationStatus,
  readFirestoreVotes,
  rejectFirestoreSegment,
  reconcileDataset,
  registerDataset,
  writeFirestoreApproval,
  writeFirestoreVote,
  type ReconciliationResult,
  type StoredReviewItem,
} from '@/lib/lts-firestore';
import { listVoteRecords, readVoteRecord, writeVoteRecord } from '@/lib/lts-vote-store';
import type { LtsApproval, ModerationStatus, ReviewerAudit, StoredLtsVote, VoteSegment } from '@/lib/lts-voting';

function digest(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

function legacySegmentKey(dataset: string, segmentId: string): string {
  return digest(`${dataset}\0${segmentId}`).slice(0, 32);
}

export async function saveCommunityVote(vote: StoredLtsVote): Promise<void> {
  if (firestoreConfigured()) return writeFirestoreVote(vote);
  return writeVoteRecord(`votes/${vote.dataset}/${legacySegmentKey(vote.dataset, vote.segmentId)}/${vote.voterKey}-${Date.now()}.json`, vote);
}

export async function communityVotes(dataset: string, segmentId: string): Promise<StoredLtsVote[]> {
  if (firestoreConfigured()) return readFirestoreVotes(dataset, segmentId);
  return (await listVoteRecords<StoredLtsVote>(`votes/${dataset}/${legacySegmentKey(dataset, segmentId)}/`, 1000))
    .filter((vote) => vote.dataset === dataset && vote.segmentId === segmentId);
}

export async function communityApproval(dataset: string, segmentId: string): Promise<LtsApproval | null> {
  if (firestoreConfigured()) return readFirestoreApproval(dataset, segmentId);
  return readVoteRecord<LtsApproval>(`approvals/${dataset}/${legacySegmentKey(dataset, segmentId)}.json`);
}

export async function saveCommunityApproval(approval: LtsApproval, reviewer?: ReviewerAudit): Promise<void> {
  if (firestoreConfigured()) return writeFirestoreApproval(approval, reviewer);
  return writeVoteRecord(`approvals/${approval.dataset}/${legacySegmentKey(approval.dataset, approval.segmentId)}.json`, approval);
}

export async function communityModerationStatus(dataset: string, segmentId: string): Promise<ModerationStatus | null> {
  if (firestoreConfigured()) return readFirestoreModerationStatus(dataset, segmentId);
  return (await communityVotes(dataset, segmentId)).length ? 'pending' : null;
}

export async function communityReviewItems(status: ModerationStatus = 'pending'): Promise<StoredReviewItem[]> {
  if (!firestoreConfigured()) return [];
  return listFirestoreReviewItems(status);
}

export async function rejectCommunitySegment(dataset: string, segmentId: string, reviewer: ReviewerAudit): Promise<void> {
  if (!firestoreConfigured()) throw new Error('Firestore is required for moderation.');
  await rejectFirestoreSegment(dataset, segmentId, reviewer);
}

export function communityApprovalSource(): 'firestore' | 'public' | 'blob' {
  return approvalSource({
    firestore: firestoreConfigured(), development: process.env.NODE_ENV === 'development',
    preview: readOnlyCommunity(),
    publicRead: process.env.LTS_USE_PUBLIC_COMMUNITY_APPROVALS === 'true' && process.env.VERCEL_ENV !== 'production',
    blob: Boolean(process.env.BLOB_READ_WRITE_TOKEN || (process.env.VERCEL_OIDC_TOKEN && process.env.BLOB_STORE_ID)),
  });
}

export async function publishedCommunityApprovals(dataset: string): Promise<Array<Record<string, unknown>>> {
  const source = communityApprovalSource();
  if (source === 'firestore') return listPublishedApprovals(dataset) as Promise<Array<Record<string, unknown>>>;
  if (source === 'public') {
    // Preview routing only needs the published ratings and geometry. Do not
    // request a separate vote history for every road in a state.
    const params = new URLSearchParams({ dataset, approved: '1' });
    const response = await fetch(`https://ausbug.app/ltsmap/api/lts-votes?${params}`, {
      next: { revalidate: 60 }, signal: AbortSignal.timeout(12000),
    });
    if (!response.ok) throw new Error('Published community records are unavailable.');
    const collection = await response.json();
    if (collection?.type !== 'FeatureCollection' || !Array.isArray(collection.features)) {
      throw new Error('Published community records are invalid.');
    }
    return collection.features.flatMap((feature: GeoJSON.Feature) => {
      const fields = feature.properties;
      if (fields?.path_only) return [];
      if (typeof fields?.segment_id !== 'string' || !isLtsVoteLevel(fields.lts)) {
        throw new Error('Invalid published road rating.');
      }
      // Preserve the original choice for updated 30 km/h tiles. A reviewed
      // exception and a legacy record without a target keep the published score.
      return [{ dataset, segmentId: fields.segment_id, approvedLts: fields.lts,
        targetLts: fields.minimum_rating_override ? undefined : fields.target_lts,
        status: fields.reconciliation_status, geometry: feature.geometry }];
    });
  }
  return (await listVoteRecords<LtsApproval>(`approvals/${dataset}/`, 1000))
    .filter((approval) => approval.dataset === dataset) as unknown as Array<Record<string, unknown>>;
}

export async function reconcileCommunityDataset(dataset: string, segments: VoteSegment[], complete: boolean): Promise<ReconciliationResult> {
  if (!firestoreConfigured()) throw new Error('Firestore is required for dataset reconciliation.');
  return reconcileDataset(dataset, segments, complete);
}

export async function registerCommunityDataset(dataset: string, values: Record<string, unknown>): Promise<void> {
  if (!firestoreConfigured()) return;
  await registerDataset(dataset, values);
}
