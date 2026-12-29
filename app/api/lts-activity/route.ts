import { NextRequest, NextResponse } from 'next/server';
import { firestoreConfigured, recentCommunitySegments } from '@/lib/lts-firestore';
import { currentApprovalBase, projectApprovedLts, publishedLtsContributions } from '@/lib/lts-voting';
import { readOnlyCommunity } from '@/lib/community-access';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const cursor = request.nextUrl.searchParams.get('cursor') || undefined;
  if (cursor && !/^[a-f0-9]{40}$/.test(cursor)) return NextResponse.json({ error: 'Invalid page.' }, { status: 400 });
  try {
    if (readOnlyCommunity()) {
      return NextResponse.json(await publicActivity(cursor), { headers: { 'Cache-Control': 'no-store' } });
    }
    if (!firestoreConfigured()) throw new Error('Community storage is unavailable.');
    const { items, nextCursor } = await recentCommunitySegments(cursor);
    const activity = items.filter(item => item.record.moderationStatus !== 'rejected').map(({ documentId, record, approval, votes }) => {
      const published = record.moderationStatus === 'approved' && Boolean(approval)
        && approval?.status !== 'needs_review' && approval?.status !== 'orphaned';
      const geometry = record.current.geometry;
      const points: number[][] = geometry.type === 'LineString' ? geometry.coordinates
        : geometry.type === 'Point' ? [geometry.coordinates]
        : geometry.type === 'MultiLineString' ? geometry.coordinates.flat() : [];
      const point = points[Math.floor(points.length / 2)];
      return {
        id: documentId,
        dataset: record.dataset,
        name: record.current.name || 'Unnamed road/path',
        updatedAt: record.lastContributionAt,
        status: published ? 'published' : 'pending',
        baseLts: published ? currentApprovalBase(approval!) : null,
        lts: published ? projectApprovedLts(currentApprovalBase(approval!), approval!.targetLts, record.current.maxspeed) : null,
        publishedAt: published ? approval!.approvedAt : null,
        contributions: publishedLtsContributions(votes, published),
        center: point?.length >= 2 ? point.slice(0, 2) : null,
      };
    });
    return NextResponse.json({ activity, nextCursor }, { headers: { 'Cache-Control': 'no-store' } });
  } catch {
    return NextResponse.json({ error: 'Community activity is temporarily unavailable. Please try again.' }, { status: 503 });
  }
}

// Read only the public page without forwarding request headers or rebuilding
// it from per-state overlays and individual contribution histories.
async function publicActivity(cursor?: string) {
  const url = new URL('https://ausbug.app/ltsmap/api/lts-activity');
  if (cursor) url.searchParams.set('cursor', cursor);
  const response = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(12000) });
  if (!response.ok) throw new Error('Public activity unavailable');
  return response.json();
}
