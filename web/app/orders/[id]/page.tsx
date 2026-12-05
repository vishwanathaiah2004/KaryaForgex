import { Suspense } from 'react';
import type { Metadata } from 'next';
import { PinGate } from '@/components/pin-gate';
import { OrderView } from '@/components/order/order-view';

export const metadata: Metadata = { title: 'Order Detail — KaryaAI' };

async function OrderFromParams({ params }: { params: PageProps<'/orders/[id]'>['params'] }) {
  const { id } = await params;
  return <OrderView id={id.replace(/\D/g, '').slice(0, 6)} />;
}

export default function OrderPage({ params }: PageProps<'/orders/[id]'>) {
  return (
    <PinGate>
      <Suspense fallback={null}>
        <OrderFromParams params={params} />
      </Suspense>
    </PinGate>
  );
}
