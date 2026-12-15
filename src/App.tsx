import { useEffect } from 'react';
import { useLocation } from 'wouter';
import { Toaster } from './components/Toaster';
import { useSpot } from './hooks/useSpot';
import { MapScreen } from './pages/MapScreen';

export function App() {
  const spotState = useSpot();
  const [location, setLocation] = useLocation();
  // The map is the app. Old links (/find, /calibrate/…) land on it too.
  useEffect(() => {
    if (location !== '/') setLocation('/', { replace: true });
  }, [location, setLocation]);
  return (
    <>
      <MapScreen spotState={spotState} />
      <Toaster />
    </>
  );
}
