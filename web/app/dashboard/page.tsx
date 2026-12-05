import type { Metadata } from 'next';
import { PinGate } from '@/components/pin-gate';
import { DashboardView } from '@/components/dashboard/dashboard-view';

export const metadata: Metadata = { title: 'Operations Dashboard — KaryaAI' };

export default function DashboardPage() {
  return (
    <PinGate>
      <DashboardView />
    </PinGate>
  );
}
