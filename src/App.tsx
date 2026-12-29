import { useLocation } from 'wouter';
import { carKeyFrom } from '../shared/carLink';
import { Toaster } from './components/Toaster';
import { useCar } from './hooks/useCar';
import { MapScreen } from './pages/MapScreen';
import { PlainAddress } from './pages/PlainAddress';
import { PlainPage } from './pages/PlainPage';

export function App() {
  const [location] = useLocation();
  const key = carKeyFrom(location);
  return (
    <>
      {key ? (
        <CarPage key={key} carKey={key} />
      ) : location.startsWith('/c/') ? (
        <BadLink />
      ) : (
        <PlainAddress />
      )}
      <Toaster />
    </>
  );
}

function CarPage({ carKey }: { carKey: string }) {
  const car = useCar(carKey);
  return car.status === 'unknown' ? <BadLink /> : <MapScreen carKey={carKey} car={car} />;
}

const BadLink = () => <PlainPage title="This link doesn’t work">Check that you copied all of it. If it’s brand new, try again in a minute.</PlainPage>;
