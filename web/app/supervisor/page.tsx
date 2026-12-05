import type { Metadata } from 'next';
import { PinGate } from '@/components/pin-gate';
import { SupervisorView } from '@/components/voice/supervisor-view';

export const metadata: Metadata = { title: 'Supervisor — KaryaAI' };

export default function SupervisorPage() {
  return (
    <PinGate dark>
      <SupervisorView />
    </PinGate>
  );
}
