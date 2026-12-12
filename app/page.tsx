import { liveCommunity } from '@/lib/community-access';
import LtsMap from '@/app/components/LtsMap';
export default function Page(){return <LtsMap contributionsEnabled={liveCommunity()}/>;}
