// The app: one full-screen map with your car, and two plates on it.
//   Top, the sign: when to move the car (street cleaning), styled like a NYC
//   parking sign whose inset rule turns amber, then red, as the time nears.
//   With no car saved it suggests the side near home that stays clean longest.
//   The bell asks for a phone alert an hour before.
//   The first time a link is opened it asks where home is.
//   Bottom, the car card: how far the car is, hydrant and cleaning notes,
//   and "Walk to car".

import { Bell, BellOff, BellRing, BrushCleaning, Check, Crosshair, Footprints, House, LocateFixed, MapPin, Maximize2, RotateCw, StickyNote } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { prettyStreet, sideWord } from '../../shared/cleaning';
import type { CarMapHandle, Insets } from '../components/CarMap';
import { CarPin, CleaningGlyph, HomePin, HydrantGlyph, ParkGlyph } from '../components/Glyphs';
import type { Car } from '../hooks/useCar';
import { carApi, toApiError } from '../lib/api';
import {
  cleaningAt,
  cleaningNear,
  formatAge,
  formatDistance,
  haversineMeters,
  hydrantNear,
  hydrantText,
  longestFree,
  moveByFor,
  moveByStatus,
  noMoveByText,
  untilText,
  walkMinutes,
  walkUrl,
  whenText,
  type LatLng,
} from '../lib/car';
import { alertsState, turnOffAlerts, turnOnAlerts, type AlertsState } from '../lib/carAlerts';
import { toast } from '../lib/toast';
import './map-page.css';
import './map-screen.css';

const loadCarMap = () => import('../components/CarMap');
const CarMap = lazy(loadCarMap);

function useNow(everyMs: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(id);
  }, [everyMs]);
  return now;
}

function currentPosition(): Promise<LatLng> {
  return new Promise((resolve, reject) => {
    if (!navigator.geolocation) return reject(new Error('no geolocation'));
    navigator.geolocation.getCurrentPosition(
      (pos) => resolve({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      reject,
      { enableHighAccuracy: true, timeout: 10_000 },
    );
  });
}

/** Urgency of the sign: its inset rule and countdown take this color. */
type SignTone = 'go' | 'soon' | 'late' | 'off';
const TONE: Record<'ok' | 'soon' | 'late', SignTone> = { ok: 'go', soon: 'soon', late: 'late' };

interface Sign {
  glyph: 'cleaning' | 'park' | 'home' | 'none';
  tone: SignTone;
  /** Lead-in line, read together with `main` ("Move by" / "Tomorrow 7 PM"). */
  lead: string | null;
  main: string;
  sub: ReactNode;
}

const timeOf = (ms: number, now: number) => whenText(ms, now).replace(/^Today /, '');

export function MapScreen({ carKey, car: saved }: { carKey: string; car: Car }) {
  const { status, home, spot } = saved;
  const [me, setMe] = useState<LatLng | null>(null);
  const [placingPin, setPlacing] = useState<'car' | 'home' | null>(null);
  /** The crosshair is out for this pin; for home without being asked, until it has been set once. */
  const placing = placingPin ?? (home === null ? 'home' : null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const now = useNow(30_000);
  const map = useRef<CarMapHandle>(null);
  const pageRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const signRef = useRef<HTMLElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const [alerts, setAlerts] = useState<AlertsState | null>(null);

  // The map credits sit under the sign + controls stack, whose height changes with the sign's text.
  useEffect(() => {
    const top = topRef.current;
    const page = pageRef.current;
    if (!top || !page || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => page.style.setProperty('--top-h', `${Math.round(top.getBoundingClientRect().bottom)}px`));
    ro.observe(top);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    alertsState(carApi(carKey))
      .then(setAlerts)
      .catch(() => setAlerts('off'));
  }, [carKey]);

  // The map waits for the car and home, so that it opens in the right place; its code needn't.
  useEffect(() => void loadCarMap(), []);

  const car = spot ? { lat: spot.lat, lng: spot.lng } : null;
  const cleaning = car ? cleaningAt(car, now, spot?.faceId) : null;
  const moveBy = spot ? moveByStatus(spot, now) : null;
  const hydrant = car ? hydrantNear(car) : null;
  // One line like the other facts: red (and announced) only when it's likely too close.
  const hydrantLine = hydrant && (
    <p className={`car-hydrant${hydrant.tone === 'late' ? ' is-late' : ''}`} role={hydrant.tone === 'late' ? 'alert' : undefined}>
      <HydrantGlyph size={18} />
      <span>{hydrantText(hydrant)}</span>
    </p>
  );

  const run = async (label: string, action: () => Promise<unknown>, failure: string) => {
    setBusy(label);
    setError(null);
    try {
      await action();
    } catch (e) {
      setError(`${failure} ${toApiError(e).message}`);
    } finally {
      setBusy(null);
    }
  };

  /** Save the car here; the move-by time comes from this block's street cleaning. Buzzes if it's right by a hydrant. */
  const park = async (p: LatLng, faceId?: string | null, keepNote = true) => {
    const auto = moveByFor(p, Date.now(), faceId);
    // Moving the pin or switching sides keeps the note; a fresh "I parked here" clears it.
    await saved.saveSpot({ lat: p.lat, lng: p.lng, note: keepNote ? (spot?.note ?? '') : '', moveBy: auto.moveBy, faceId: auto.faceId });
    const h = hydrantNear(p);
    if (h?.tone === 'late' && (spot?.lat !== p.lat || spot?.lng !== p.lng)) {
      navigator.vibrate?.([200, 100, 200]);
      toast(`${hydrantText(h)}. Check the curb.`, 'error', 6000);
    }
  };

  const toggleAlerts = () => {
    if (alerts === 'home-screen') return toast('For alerts on iPhone: tap Share, then "Add to Home Screen", and open the app from there.', 'info', 8000);
    if (alerts === 'unsupported') return toast("This browser can't show alerts.", 'error');
    void run(
      'alerts',
      async () => {
        if (alerts === 'on') {
          await turnOffAlerts(carApi(carKey));
          setAlerts('off');
          toast('Alerts off', 'info');
        } else {
          await turnOnAlerts(carApi(carKey));
          setAlerts('on');
          toast("Alerts on. You'll get one an hour before Move by.");
        }
      },
      "Couldn't change alerts.",
    );
  };

  const parkHere = () =>
    run(
      'gps',
      async () => {
        let p: LatLng;
        try {
          p = await currentPosition();
        } catch {
          setPlacing('car');
          throw new Error('Drag the map so the pin sits where you parked.');
        }
        await park(p, null, false);
        map.current?.frame();
      },
      "Couldn't get your location.",
    );

  const savePlaced = () =>
    run(
      'place',
      async () => {
        const c = map.current?.center();
        if (!c) throw new Error('The map is still loading.');
        if (placing === 'home') {
          const first = home === null;
          await saved.saveHome(c);
          if (first) toast('Home saved. Tap the house on the map to move it.', 'info', 6000);
        } else {
          await park(c);
        }
        setPlacing(null);
        map.current?.frame();
      },
      placing === 'home' ? "Couldn't save your home." : "Couldn't save the spot.",
    );

  const sign = signFor();
  function signFor(): Sign {
    if (status === 'error') return { glyph: 'none', tone: 'off', lead: null, main: "Can't load your car", sub: saved.error };
    if (spot === undefined) return { glyph: 'none', tone: 'off', lead: null, main: '', sub: null };
    if (placing === 'home') return { glyph: 'home', tone: 'go', lead: null, main: "Where's home?", sub: 'Drag the map so the pin sits on your home' };
    if (placing) return { glyph: 'park', tone: 'go', lead: null, main: 'Place your car', sub: 'Drag the map so the pin sits where you parked' };
    if (!spot) {
      const best = home ? longestFree(cleaningNear(home, now)) : null;
      if (!best?.next) return { glyph: 'park', tone: 'off', lead: null, main: "Where's your car?", sub: 'Save the spot when you park' };
      return {
        glyph: 'park',
        tone: 'go',
        lead: 'Best side near home',
        main: `${prettyStreet(best.face.street)}, ${sideWord(best.face)} side`,
        sub: `No cleaning until ${whenText(best.next.start, now)}`,
      };
    }
    if (cleaning?.next?.active && moveBy?.tone === 'late') {
      return { glyph: 'cleaning', tone: 'late', lead: 'Street cleaning now', main: `Until ${timeOf(cleaning.next.end, now)}`, sub: <strong>Move the car</strong> };
    }
    if (moveBy && spot.moveBy != null) {
      const tone = TONE[moveBy.tone];
      if (tone === 'late') return { glyph: 'cleaning', tone, lead: 'Move-by time passed', main: whenText(spot.moveBy, now), sub: <strong>Move the car</strong> };
      return { glyph: 'cleaning', tone, lead: 'Move by', main: whenText(spot.moveBy, now), sub: <strong>{untilText(spot.moveBy, now)}</strong> };
    }
    return { glyph: 'cleaning', tone: 'off', lead: null, ...noMoveByText(cleaning) };
  }

  /** Map area under the sign and the car card (a left column on wide screens). */
  const insets = (): Insets => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const sign = signRef.current?.getBoundingClientRect();
    const card = cardRef.current?.getBoundingClientRect();
    if (w >= 760) return { top: 80, bottom: 60, left: Math.max(sign?.right ?? 0, card?.right ?? 0) + 60, right: 90 };
    // The car pin stands ~60px above its spot, so leave that much under the sign.
    return { top: (sign?.bottom ?? 110) + 70, bottom: card ? h - card.top + 24 : 300, left: 44, right: 96 };
  };

  const dist = me && car ? haversineMeters(me, car) : null;
  const parkedAgo = spot ? formatAge(Math.max(0, Math.round((now - spot.createdAt) / 1000))) : null;

  return (
    <div ref={pageRef} className="map-page">
      <Suspense fallback={<div className="car-map skeleton" />}>
        {status === 'ready' && (
          <CarMap
            ref={map}
            home={home ?? null}
            car={car}
            placing={placing}
            insets={insets}
            onMe={setMe}
            onCarMoved={(p) => void run('drag', () => park(p), "Couldn't save the new spot.")}
            onHomeTap={() => setPlacing((now) => now ?? 'home')}
          />
        )}
        {status === 'loading' && <div className="car-map skeleton" />}
      </Suspense>

      <div ref={topRef} className="map-top">
        <section ref={signRef} className={`sign sign-${sign.tone}`} aria-label="When to move the car">
          <div className="sign-glyph">
            {sign.glyph === 'cleaning' ? <CleaningGlyph size={44} /> : sign.glyph === 'park' ? <ParkGlyph size={40} color={sign.tone === 'off' ? 'var(--gray)' : undefined} /> : sign.glyph === 'home' ? <House size={36} aria-hidden="true" /> : null}
          </div>
          <div className="sign-text">
            {status === 'loading' ? (
              <div className="skeleton sign-skeleton" />
            ) : (
              <>
                {/* Announce what to do and when, not every tick of the countdown. */}
                <div role="status" aria-live="polite">
                  {sign.lead && <p className="sign-lead">{sign.lead}</p>}
                  <p className="sign-main">{sign.main}</p>
                </div>
                {sign.sub && <p className="sign-sub">{sign.sub}</p>}
              </>
            )}
          </div>
          {spot && !placing && (
            <button
              type="button"
              className={`bell-btn${alerts === 'on' ? ' is-on' : ''}`}
              onClick={toggleAlerts}
              disabled={!alerts || busy === 'alerts'}
              aria-pressed={alerts === 'on'}
              aria-label={alerts === 'on' ? 'Alerts on. Tap to turn off.' : 'Alert me an hour before I have to move the car'}
            >
              {alerts === 'on' ? <BellRing size={20} aria-hidden="true" /> : alerts === 'off' || !alerts ? <Bell size={20} aria-hidden="true" /> : <BellOff size={20} aria-hidden="true" />}
            </button>
          )}
        </section>
        <div className="map-controls">
          <div className="ctl-group glass">
            <button type="button" onClick={() => map.current?.locate()} aria-label="Show where I am">
              <LocateFixed size={21} aria-hidden="true" />
            </button>
            <button type="button" onClick={() => map.current?.frame()} aria-label="Show car and home">
              <Maximize2 size={20} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>

      {placing && (
        <div className="crosshair" aria-hidden="true">
          {placing === 'home' ? (
            <HomePin />
          ) : (
            <>
              <CarPin lifted />
              <div className="crosshair-dot" />
            </>
          )}
        </div>
      )}

      <section ref={cardRef} className="car-card" aria-label="Your car">
        {status === 'error' ? (
          <button type="button" className="btn btn-primary btn-block btn-big" onClick={saved.retry}>
            <RotateCw size={20} aria-hidden="true" /> Try again
          </button>
        ) : spot === undefined ? (
          <div className="car-skeleton">
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        ) : home === null ? (
          <button type="button" className="btn btn-primary btn-block btn-big" onClick={savePlaced} disabled={!!busy}>
            <Check size={22} aria-hidden="true" /> {busy === 'place' ? 'Saving…' : 'This is home'}
          </button>
        ) : placing ? (
          <div className="car-row">
            <button type="button" className="btn btn-plain" onClick={() => setPlacing(null)} disabled={!!busy}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={savePlaced} disabled={!!busy}>
              <Check size={20} aria-hidden="true" /> {busy === 'place' ? 'Saving…' : placing === 'home' ? 'This is home' : 'Car is here'}
            </button>
          </div>
        ) : !spot || !car ? (
          <>
            <button type="button" className="btn btn-primary btn-block btn-big" onClick={parkHere} disabled={!!busy}>
              <MapPin size={22} aria-hidden="true" /> {busy === 'gps' ? 'Getting your location…' : 'I parked here'}
            </button>
            <button type="button" className="btn btn-plain btn-block" onClick={() => setPlacing('car')} disabled={!!busy}>
              <Crosshair size={18} aria-hidden="true" /> Set it on the map instead
            </button>
          </>
        ) : (
          <>
            <header className="car-head">
              <div className="car-where">
                <h2>{dist !== null ? `${formatDistance(dist)} away` : 'Your car'}</h2>
                <p>
                  {dist !== null && `${walkMinutes(dist)} min walk. `}
                  Parked {parkedAgo}.
                </p>
              </div>
            </header>

            {(hydrant || cleaning || spot.note) && (
              <div className="car-facts">
                {hydrant?.tone === 'late' && hydrantLine}
                {cleaning && (
                  <p>
                    <BrushCleaning size={18} aria-hidden="true" />
                    <span>
                      {cleaning.next?.active ? (
                        <strong className="warn">Street cleaning now, until {timeOf(cleaning.next.end, now)}.</strong>
                      ) : (
                        <>{cleaning.schedule ? `Cleaning ${cleaning.schedule}` : 'Check the cleaning signs'}. </>
                      )}{' '}
                      {cleaning.label.replace(/ \(.*\)$/, '')}.
                      {cleaning.others.map((f) => (
                        <button key={f.id} type="button" className="btn-link side-link" onClick={() => void run('side', () => park(car, f.id), "Couldn't switch sides.")} disabled={!!busy}>
                          Parked on the {sideWord(f)} side?
                        </button>
                      ))}
                    </span>
                  </p>
                )}
                {spot.note && (
                  <p>
                    <StickyNote size={18} aria-hidden="true" />
                    <span>{spot.note}</span>
                  </p>
                )}
                {hydrant?.tone === 'soon' && hydrantLine}
              </div>
            )}

            <a className="btn btn-primary btn-block btn-big" href={walkUrl(car)}>
              <Footprints size={22} aria-hidden="true" /> Walk to car
            </a>
            <div className="car-row">
              <button type="button" className="btn btn-plain" onClick={() => setPlacing('car')} disabled={!!busy}>
                <MapPin size={18} aria-hidden="true" /> Move pin
              </button>
              <button type="button" className="btn btn-plain" onClick={() => void run('clear', saved.clearSpot, "Couldn't clear the spot.")} disabled={!!busy}>
                <Check size={18} aria-hidden="true" /> Got my car
              </button>
            </div>
          </>
        )}
        {error && (
          <p className="car-error" role="alert">
            {error}
          </p>
        )}
      </section>

    </div>
  );
}
