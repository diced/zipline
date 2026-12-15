import { MAX_INT32 } from '@/lib/primitive';
import { useEffect, useState } from 'react';

export function useRequestTime(requests: { expiresAt: Date | string | null }[]) {
  const [now, setNow] = useState(() => new Date());
  const next = requests.reduce((earliest, { expiresAt }) => {
    const time = expiresAt ? new Date(expiresAt).getTime() : 0;
    return time > now.getTime() ? Math.min(earliest, time) : earliest;
  }, Infinity);

  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = setTimeout(() => setNow(new Date()), Math.min(next - Date.now(), MAX_INT32));
    return () => clearTimeout(timer);
  }, [next, now]);

  return now;
}
