// The app: one full-screen map with your car, and two plates on it.
//   Top, the sign: when to move the car (street cleaning), styled like a NYC
//   parking sign whose inset rule turns amber, then red, as the time nears.
//   With no car saved it suggests the side near home that stays clean longest.
//   The bell asks for a phone alert an hour before.
//   Bottom, the car card: how far the car is, hydrant and cleaning notes,
//   "Walk to car", and "Find parking" (cameras + street cleaning near home),
//   which opens as a sheet (a side panel on wide screens).

import { Bell, BellOff, BellRing, BrushCleaning, Check, Crosshair, Footprints, LocateFixed, MapPin, Maximize2, StickyNote, X } from 'lucide-react';
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react';
import { useLocation } from 'wouter';
import { prettyStreet, sideWord } from '../../shared/cleaning';
import { formatAge } from '../../shared/freshness';
import type { CarMapHandle, Insets } from '../components/CarMap';
import { CarPin, CleaningGlyph, HydrantGlyph, ParkGlyph } from '../components/Glyphs';
import type { SpotState } from '../hooks/useSpot';
import { toApiError } from '../lib/api';
import {
  cleaningAt,
  cleaningNear,
  formatDistance,
  getHome,
  haversineMeters,
  hydrantNear,
  hydrantText,
  longestFree,
  moveByFor,
  moveByStatus,
  untilText,
  walkMinutes,
  walkUrl,
  whenText,
  type LatLng,
} from '../lib/car';
import { alertsState, turnOffAlerts, turnOnAlerts, type AlertsState } from '../lib/carAlerts';
import { toast } from '../lib/toast';
import { HomePage } from './HomePage';
import './map-page.css';
import './map-screen.css';

const CarMap = lazy(() => import('../components/CarMap'));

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
  glyph: 'cleaning' | 'park' | 'none';
  tone: SignTone;
  /** Lead-in line, read together with `main` ("Move by" / "Tomorrow 7 PM"). */
  lead: string | null;
  main: string;
  sub: ReactNode;
}

const timeOf = (ms: number, now: number) => whenText(ms, now).replace(/^Today /, '');

export function MapScreen({ spotState }: { spotState: SpotState }) {
  const { spot, save, clear } = spotState;
  const [location, navigate] = useLocation();
  const findOpen = location === '/find';
  const [home] = useState<LatLng>(getHome);
  const [me, setMe] = useState<LatLng | null>(null);
  const [placing, setPlacing] = useState(false);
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
    alertsState()
      .then(setAlerts)
      .catch(() => setAlerts('off'));
  }, []);

  const car = spot ? { lat: spot.lat, lng: spot.lng } : null;
  const cleaning = car ? cleaningAt(car, now, spot?.faceId) : null;
  const moveBy = spot ? moveByStatus(spot, now) : null;
  const hydrant = car ? hydrantNear(car) : null;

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

  /** Save the car here; the move-by time comes from this block's street cleaning. Buzzes if it's next to a hydrant. */
  const park = async (p: LatLng, faceId?: string | null, keepNote = true) => {
    const auto = moveByFor(p, Date.now(), faceId);
    // Moving the pin or switching sides keeps the note; a fresh "I parked here" clears it.
    await save({ lat: p.lat, lng: p.lng, note: keepNote ? (spot?.note ?? '') : '', moveBy: auto.moveBy, faceId: auto.faceId });
    const h = hydrantNear(p);
    if (h && (spot?.lat !== p.lat || spot?.lng !== p.lng)) {
      navigator.vibrate?.([200, 100, 200]);
      toast(hydrantText(h), 'error', 7000);
    }
  };

  const toggleAlerts = () => {
    if (alerts === 'home-screen') return toast('For alerts on iPhone: tap Share, then "Add to Home Screen", and open the app from there.', 'info', 8000);
    if (alerts === 'unsupported') return toast("This browser can't show alerts.", 'error');
    void run(
      'alerts',
      async () => {
        if (alerts === 'on') {
          await turnOffAlerts();
          setAlerts('off');
          toast('Alerts off', 'info');
        } else {
          await turnOnAlerts();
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
          setPlacing(true);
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
        await park(c);
        setPlacing(false);
        map.current?.frame();
      },
      "Couldn't save the spot.",
    );

  const sign = signFor();
  function signFor(): Sign {
    if (placing) return { glyph: 'park', tone: 'go', lead: null, main: 'Place your car', sub: 'Drag the map so the pin sits where you parked' };
    if (spot === undefined) return { glyph: 'none', tone: 'off', lead: null, main: '', sub: null };
    if (!spot) {
      const best = longestFree(cleaningNear(home, now));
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
    return { glyph: 'park', tone: 'go', lead: null, main: 'No street cleaning', sub: 'on this block' };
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
    <div ref={pageRef} className={`map-page${findOpen ? ' is-finding' : ''}`}>
      <Suspense fallback={<div className="car-map skeleton" />}>
        <CarMap
          ref={map}
          home={home}
          car={car}
          placing={placing}
          insets={insets}
          onMe={setMe}
          onCarMoved={(p) => void run('drag', () => park(p), "Couldn't save the new spot.")}
        />
      </Suspense>

      <div ref={topRef} className="map-top">
        <section ref={signRef} className={`sign sign-${sign.tone}`} aria-label="When to move the car">
          <div className="sign-glyph">
            {sign.glyph === 'cleaning' ? <CleaningGlyph size={44} /> : sign.glyph === 'park' ? <ParkGlyph size={40} color={sign.tone === 'off' ? 'var(--gray)' : undefined} /> : null}
          </div>
          <div className="sign-text">
            {spot === undefined && !placing ? (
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
          <CarPin lifted />
          <div className="crosshair-dot" />
        </div>
      )}

      <section ref={cardRef} className="car-card" aria-label="Your car">
        {spot === undefined ? (
          <div className="car-skeleton">
            <div className="skeleton" />
            <div className="skeleton" />
          </div>
        ) : placing ? (
          <div className="car-row">
            <button type="button" className="btn btn-plain" onClick={() => setPlacing(false)} disabled={!!busy}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={savePlaced} disabled={!!busy}>
              <Check size={20} aria-hidden="true" /> {busy === 'place' ? 'Saving…' : 'Car is here'}
            </button>
          </div>
        ) : !spot || !car ? (
          <>
            <button type="button" className="btn btn-primary btn-block btn-big" onClick={parkHere} disabled={!!busy}>
              <MapPin size={22} aria-hidden="true" /> {busy === 'gps' ? 'Getting your location…' : 'I parked here'}
            </button>
            <div className="car-row">
              <button type="button" className="btn btn-plain" onClick={() => setPlacing(true)} disabled={!!busy}>
                <Crosshair size={18} aria-hidden="true" /> Set on map
              </button>
              <button type="button" className="btn btn-plain" onClick={() => navigate('/find')}>
                <ParkGlyph size={20} /> Find parking
              </button>
            </div>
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
              <button type="button" className="find-btn" onClick={() => navigate('/find')} aria-label="Find parking">
                <ParkGlyph size={22} />
                <span>Find parking</span>
              </button>
            </header>

            {(hydrant || cleaning || spot.note) && (
              <div className="car-facts">
                {hydrant && (
                  <p className={`car-hydrant tone-${hydrant.tone === 'late' ? 'red' : 'orange'}`} role="alert">
                    <HydrantGlyph size={18} />
                    <span>{hydrantText(hydrant)}</span>
                  </p>
                )}
                {cleaning && (
                  <p>
                    <BrushCleaning size={18} aria-hidden="true" />
                    <span>
                      {cleaning.next?.active ? (
                        <strong className="warn">Street cleaning now, until {timeOf(cleaning.next.end, now)}.</strong>
                      ) : (
                        <>Cleaning {cleaning.schedule ?? 'not posted'}. </>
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
              </div>
            )}

            <a className="btn btn-primary btn-block btn-big" href={walkUrl(car)}>
              <Footprints size={22} aria-hidden="true" /> Walk to car
            </a>
            <div className="car-row">
              <button type="button" className="btn btn-plain" onClick={() => setPlacing(true)} disabled={!!busy}>
                <MapPin size={18} aria-hidden="true" /> Move pin
              </button>
              <button type="button" className="btn btn-plain" onClick={() => void run('clear', clear, "Couldn't clear the spot.")} disabled={!!busy}>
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

      {findOpen && <FindSheet onClose={() => navigate('/')} />}
    </div>
  );
}

function FindSheet({ onClose }: { onClose(): void }) {
  const close = useRef<HTMLButtonElement>(null);
  const latestClose = useRef(onClose);
  useEffect(() => {
    latestClose.current = onClose;
  });
  useEffect(() => {
    // Focus moves into the sheet, and back to whatever opened it when it closes.
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    close.current?.focus({ preventScroll: true });
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') latestClose.current();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('keydown', onKey);
      if (opener?.isConnected) opener.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div className="find-sheet" role="dialog" aria-labelledby="find-title">
      <header className="find-head">
        <ParkGlyph size={26} />
        <h2 id="find-title">Find parking</h2>
        <button ref={close} type="button" className="find-close" onClick={onClose} aria-label="Close">
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div className="find-scroll">
        <HomePage />
      </div>
    </div>
  );
}
