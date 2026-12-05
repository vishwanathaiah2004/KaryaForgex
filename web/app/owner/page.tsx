import type { Metadata } from 'next';
import { PinGate } from '@/components/pin-gate';
import { OwnerView } from '@/components/voice/owner-view';

export const metadata: Metadata = { title: 'Owner Alert Call — KaryaAI' };

export default function OwnerPage() {
  return (
    <PinGate dark>
      <OwnerView />
    </PinGate>
  );
}
