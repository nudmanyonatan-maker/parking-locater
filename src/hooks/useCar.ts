// The car behind a private link: its home and where it's parked. Both are
// undefined until loaded, and stay so if loading fails, so a bad connection
// never looks like "no home yet" or "no car parked".

import { useCallback, useEffect, useMemo, useState } from 'react';
import type { CarState, LatLng } from '../../shared/types';
import { carApi, isAbortError, toApiError, type SpotInput } from '../lib/api';

/** 'unknown': the server has no car for this link. */
export type CarStatus = 'loading' | 'ready' | 'unknown' | 'error';

export function useCar(key: string) {
  const api = useMemo(() => carApi(key), [key]);
  const [car, setCar] = useState<CarState | null>(null);
  const [status, setStatus] = useState<CarStatus>('loading');
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    api
      .load(ctrl.signal)
      .then((loaded) => {
        setCar(loaded);
        setStatus('ready');
      })
      .catch((e: unknown) => {
        if (isAbortError(e)) return;
        const err = toApiError(e);
        setError(err.message);
        setStatus(err.code === 'unknown_car' ? 'unknown' : 'error');
      });
    return () => ctrl.abort();
  }, [api, attempt]);

  const retry = useCallback(() => {
    setStatus('loading');
    setError(null);
    setAttempt((n) => n + 1);
  }, []);

  const saveHome = useCallback(
    async (p: LatLng) => {
      const home = await api.saveHome(p);
      setCar((c) => c && { ...c, home });
    },
    [api],
  );

  const saveSpot = useCallback(
    async (input: SpotInput) => {
      const spot = await api.saveSpot(input);
      setCar((c) => c && { ...c, spot });
    },
    [api],
  );

  const clearSpot = useCallback(async () => {
    await api.clearSpot();
    setCar((c) => c && { ...c, spot: null });
  }, [api]);

  return { status, error, home: car?.home, spot: car?.spot, retry, saveHome, saveSpot, clearSpot };
}

export type Car = ReturnType<typeof useCar>;
