// The app's plain address. It shows no car by itself, but a phone that is
// signed up for a car's alerts goes straight to that car (findMyCar).

import { useEffect, useState } from 'react';
import { useLocation } from 'wouter';
import { carPath } from '../../shared/carLink';
import { findMyCar } from '../lib/carAlerts';
import { PlainPage } from './PlainPage';

export function PlainAddress() {
  const [, navigate] = useLocation();
  const [state, setState] = useState<'looking' | 'none' | 'failed'>('looking');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let live = true;
    findMyCar().then(
      (key) => {
        if (!live) return;
        if (key) navigate(carPath(key), { replace: true });
        else setState('none');
      },
      () => live && setState('failed'),
    );
    return () => {
      live = false;
    };
  }, [attempt, navigate]);

  if (state === 'looking') return <PlainPage title="Finding your car…" quiet />;
  if (state === 'none') return <PlainPage title="Open your own link">Each car has a private link. Open the one you were sent, then add it to your Home Screen.</PlainPage>;
  const retry = () => {
    setState('looking');
    setAttempt((n) => n + 1);
  };
  return (
    <PlainPage title="Can’t load your car" action={{ label: 'Try again', onClick: retry }}>
      Can’t reach the server. Check your connection.
    </PlainPage>
  );
}
