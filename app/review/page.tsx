import { liveCommunity } from '@/lib/community-access';
import { ReviewQueue } from '@/app/components/ReviewQueue';

export default function ReviewPage() {
  if (!liveCommunity()) return <main className="p-6">Review is unavailable on this read-only map.</main>;
  return <ReviewQueue />;
}
