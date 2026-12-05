'use client';
/** Demo PIN gate (sent as x-demo-pin). Accepts ?pin=1234 once and then removes it from the URL. */
import { useEffect, useState, type FormEvent } from 'react';
import { getPin, setPin } from '@/lib/api';
import { Button } from './ui/button';
import { cn } from '@/lib/utils';

export function PinGate({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  const [pin, setPinState] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get('pin');
    if (fromUrl && /^\d{4,8}$/.test(fromUrl)) {
      setPin(fromUrl);
      url.searchParams.delete('pin');
      window.history.replaceState(null, '', url.toString());
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read browser-only storage after mount
    setPinState(getPin());
    setReady(true);
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const res = await fetch('/api/state', { headers: { 'x-demo-pin': value }, cache: 'no-store' });
    if (res.ok) {
      setPin(value);
      setPinState(value);
    } else setError(res.status === 401 ? 'Wrong PIN.' : 'API not reachable.');
  }

  if (!ready) return null;
  if (pin) return <>{children}</>;
  return (
    <main className={cn('min-h-screen flex items-center justify-center p-xl', dark ? 'bg-dark-surface text-dark-on-surface' : 'bg-light-surface text-light-on-surface')}>
      <form onSubmit={submit} className={cn('w-full max-w-[20rem] flex flex-col gap-md p-xl rounded-md border', dark ? 'bg-dark-surface-container border-dark-outline' : 'bg-light-surface-container border-light-outline')}>
        <h1 className="text-title-lg">KaryaAI demo</h1>
        <label htmlFor="pin" className={cn('text-body-sm', dark ? 'text-dark-on-surface-muted' : 'text-light-on-surface-muted')}>
          Enter the demo PIN
        </label>
        <input
          id="pin"
          inputMode="numeric"
          autoComplete="off"
          pattern="\d{4,8}"
          value={value}
          onChange={(e) => setValue(e.target.value.replace(/\D/g, '').slice(0, 8))}
          className={cn('rounded-md border px-md py-sm text-title-lg tabular-nums tracking-widest', dark ? 'bg-dark-surface border-dark-outline' : 'bg-light-surface border-light-outline')}
          autoFocus
        />
        {error ? <p role="alert" className="text-body-sm text-status-risk">{error}</p> : null}
        <Button type="submit" size="md" disabled={value.length < 4}>Continue</Button>
      </form>
    </main>
  );
}
