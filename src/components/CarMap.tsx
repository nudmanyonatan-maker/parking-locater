// MapLibre map for "My car": home (house pin, tap to move), the car (a green
// street-sign pin, draggable), a dashed line between them, your live location, and, once
// zoomed in to street level, fire hydrants (red dots) and emoji place labels.
// Loaded lazily (MapLibre is big); imperative bits are exposed via a ref.

import type { Feature, FeatureCollection } from 'geojson';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { forwardRef, useEffect, useImperativeHandle, useRef } from 'react';
import { AREA_CENTER, hydrants, type LatLng } from '../lib/car';
import { carPinHtml, HOME_SVG } from './Glyphs';
import './car-map.css';

export interface CarMapHandle {
  center(): LatLng | null;
  /** Fit home, car and you (whichever there are). */
  frame(): void;
  flyTo(p: LatLng, zoom?: number): void;
  locate(): void;
}

export interface Insets {
  top: number;
  bottom: number;
  left: number;
  right: number;
}

interface Props {
  home: LatLng | null;
  car: LatLng | null;
  /** What is being placed with the crosshair; its pin is hidden meanwhile. */
  placing: 'car' | 'home' | null;
  onCarMoved(p: LatLng): void;
  onHomeTap(): void;
  onMe(p: LatLng): void;
  /** Map area hidden under the floating cards, so framed pins stay clear of them. */
  insets?: () => Insets;
}

const ll = (p: LatLng): [number, number] => [p.lng, p.lat];
/** Used until the cards have been measured. */
const PADDING: Insets = { top: 150, bottom: 320, left: 50, right: 80 };
const dark = () => typeof window !== 'undefined' && window.matchMedia?.('(prefers-color-scheme: dark)').matches;

/** Map look. `?map=clean|satellite|3d` previews the other looks. */
type Look = 'standard' | 'clean' | 'satellite' | '3d';
const LOOKS: Look[] = ['standard', 'clean', 'satellite', '3d'];
function mapLook(): Look {
  const q = typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('map') : null;
  return LOOKS.includes(q as Look) ? (q as Look) : 'standard';
}
const styleUrl = (look: Look) => `https://tiles.openfreemap.org/styles/${dark() ? 'dark' : look === 'clean' ? 'positron' : 'liberty'}`;

/** Night colours, matched to the app's dark plates. */
const NIGHT_BG = '#1b1f24';
const NIGHT_WATER = '#102131';
const NIGHT: Record<string, Record<string, unknown>> = {
  background: { 'background-color': NIGHT_BG },
  water: { 'fill-color': NIGHT_WATER },
  waterway: { 'line-color': NIGHT_WATER },
  landuse_residential: { 'fill-color': '#1e2328', 'fill-opacity': 1 },
  landuse_park: { 'fill-color': '#1a2922' },
  landcover_wood: { 'fill-color': '#1a2922', 'fill-pattern': undefined },
  building: { 'fill-color': '#262b31', 'fill-outline-color': '#2e343b' },
  road_area_pier: { 'fill-color': NIGHT_BG },
  road_pier: { 'line-color': NIGHT_BG },
  highway_path: { 'line-color': '#2f353c' },
  highway_minor: { 'line-color': '#383f47', 'line-opacity': 1 },
  highway_major_casing: { 'line-color': NIGHT_BG },
  highway_major_inner: { 'line-color': '#4b535c' },
  highway_major_subtle: { 'line-color': '#3d4248' },
  highway_motorway_casing: { 'line-color': NIGHT_BG },
  highway_motorway_inner: { 'line-color': '#59616a' },
  highway_motorway_subtle: { 'line-color': '#3d4248' },
  highway_name_other: { 'text-color': '#aeb5bc', 'text-halo-color': NIGHT_BG, 'text-halo-width': 1.5 },
  highway_name_motorway: { 'text-color': '#b9c0c6' },
  water_name: { 'text-color': '#6b95bd', 'text-halo-color': NIGHT_WATER },
};
const nightPaint = (id: string): Record<string, unknown> | undefined =>
  NIGHT[id] ??
  (id.startsWith('place_')
    ? { 'text-color': '#8f979f', 'text-halo-color': 'rgba(27, 31, 36, 0.85)' }
    : id.startsWith('railway')
      ? { 'line-color': id.endsWith('dashline') ? NIGHT_BG : '#3a4047' }
      : undefined);

/** OpenFreeMap's dark style is near-black with grey-on-black streets; relight it so blocks and names read at night. */
function night(style: maplibregl.StyleSpecification): maplibregl.StyleSpecification {
  const layers = style.layers.map((layer) => {
    const over = nightPaint(layer.id);
    if (!over) return layer;
    const paint: Record<string, unknown> = { ...(layer.paint as Record<string, unknown> | undefined), ...over };
    for (const k of Object.keys(paint)) if (paint[k] === undefined) delete paint[k];
    return { ...layer, paint } as maplibregl.LayerSpecification;
  });
  return { ...style, layers };
}
const firstSymbol = (map: maplibregl.Map) => map.getStyle().layers.find((l) => l.type === 'symbol')?.id;

/** Aerial photos under the street names. */
function addSatellite(map: maplibregl.Map) {
  map.addSource('satellite', {
    type: 'raster',
    tiles: ['https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}'],
    tileSize: 256,
    maxzoom: 19,
    attribution: 'Imagery © Esri',
  });
  map.addLayer({ id: 'satellite', type: 'raster', source: 'satellite' }, firstSymbol(map));
}

/** Buildings in 3D (the map is tilted for this look). */
function add3dBuildings(map: maplibregl.Map) {
  if (map.getStyle().layers.some((l) => l.type === 'fill-extrusion') || !map.getSource('openmaptiles')) return;
  map.addLayer(
    {
      id: 'buildings-3d',
      type: 'fill-extrusion',
      source: 'openmaptiles',
      'source-layer': 'building',
      minzoom: 14,
      paint: {
        'fill-extrusion-color': dark() ? '#2b303b' : '#e4e0da',
        'fill-extrusion-height': ['coalesce', ['get', 'render_height'], 10],
        'fill-extrusion-base': ['coalesce', ['get', 'render_min_height'], 0],
        'fill-extrusion-opacity': 0.9,
      },
    },
    firstSymbol(map),
  );
}

/** OpenStreetMap credits must stay, but as a small ⓘ: MapLibre opens them at first, so close them once. */
function collapseAttribution(map: maplibregl.Map) {
  const el = map.getContainer().querySelector('.maplibregl-ctrl-attrib');
  const collapse = () => {
    if (!el?.classList.contains('maplibregl-compact')) return;
    el.classList.remove('maplibregl-compact-show');
    map.off('styledata', collapse);
    map.off('sourcedata', collapse);
  };
  map.on('styledata', collapse);
  map.on('sourcedata', collapse);
}

function pin(className: string, html: string) {
  const el = document.createElement('div');
  el.className = className;
  el.innerHTML = html;
  return el;
}

const LINE = () => (dark() ? '#2fb581' : '#0a7048');

// Emoji for OpenMapTiles POI classes (bodegas, Dunkin', YU, garages…).
const POI_EMOJI: Record<string, string> = {
  cafe: '☕', fast_food: '🍔', restaurant: '🍴', bar: '🍺', pub: '🍺',
  convenience: '🏪', grocery: '🛒', supermarket: '🛒', greengrocer: '🥬', bakery: '🥐',
  shop: '🛍️', clothing_store: '👕', department_store: '🏬', marketplace: '🛒',
  parking: '🅿️', fuel: '⛽', bank: '🏦', atm: '🏧', pharmacy: '💊', hospital: '🏥',
  college: '🎓', university: '🎓', school: '🏫', library: '📚',
  place_of_worship: '🕍', post: '📮', police: '🚓', fire_station: '🚒', laundry: '🧺',
  hairdresser: '💈', car: '🚙', car_repair: '🔧', hardware: '🛠️', books: '📚',
};

function emojiImage(emoji: string): ImageData {
  const size = 44;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.font = '34px "Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(emoji, size / 2, size / 2);
  return ctx.getImageData(0, 0, size, size);
}

/** Fire hydrants as small red dots once zoomed in to street level. */
function addHydrants(map: maplibregl.Map) {
  map.addSource('hydrants', {
    type: 'geojson',
    data: { type: 'FeatureCollection', features: hydrants.map((h) => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: ll(h) } })) },
  });
  map.addLayer({
    id: 'hydrants',
    type: 'circle',
    source: 'hydrants',
    minzoom: 16.4,
    paint: {
      'circle-color': dark() ? '#f0505a' : '#cc1f2f',
      'circle-radius': ['interpolate', ['linear'], ['zoom'], 16.4, 2, 18, 5.5],
      'circle-stroke-color': dark() ? NIGHT_BG : '#ffffff',
      'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 16.4, 0.8, 18, 1.8],
      'circle-opacity': ['interpolate', ['linear'], ['zoom'], 16.4, 0, 16.8, 1],
      'circle-stroke-opacity': ['interpolate', ['linear'], ['zoom'], 16.4, 0, 16.8, 1],
    },
  });
}

function hidePois(map: maplibregl.Map) {
  for (const id of ['poi_r1', 'poi_r7', 'poi_r20', 'poi']) {
    if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  }
}

function addPoiLayer(map: maplibregl.Map) {
  hidePois(map);
  if (!map.getSource('openmaptiles')) return;
  for (const [cls, emoji] of Object.entries(POI_EMOJI)) if (!map.hasImage(`poi-${cls}`)) map.addImage(`poi-${cls}`, emojiImage(emoji), { pixelRatio: 2 });
  if (!map.hasImage('poi-generic')) map.addImage('poi-generic', emojiImage('📍'), { pixelRatio: 2 });
  map.addLayer({
    id: 'poi-emoji',
    type: 'symbol',
    source: 'openmaptiles',
    'source-layer': 'poi',
    minzoom: 16.2,
    filter: [
      'all',
      ['match', ['geometry-type'], ['Point', 'MultiPoint'], true, false],
      ['!', ['match', ['get', 'class'], ['bus', 'rail', 'airport', 'ferry_terminal', 'bicycle_rental', 'entrance', 'pitch'], true, false]],
      ['has', 'name'],
    ],
    layout: {
      'icon-image': ['coalesce', ['image', ['concat', 'poi-', ['get', 'class']]], ['image', 'poi-generic']],
      'icon-size': 0.78,
      'text-field': ['get', 'name'],
      'text-font': ['Noto Sans Regular'],
      'text-size': 11,
      'text-anchor': 'top',
      'text-offset': [0, 0.7],
      'text-optional': true,
      'text-max-width': 9,
      'symbol-sort-key': ['to-number', ['coalesce', ['get', 'rank'], 100]],
    },
    paint: {
      'text-color': dark() ? '#c9ced3' : '#3a4148',
      'text-halo-color': dark() ? NIGHT_BG : '#ffffff',
      'text-halo-width': 1.4,
      'icon-opacity': ['interpolate', ['linear'], ['zoom'], 16.2, 0, 16.6, 1],
      'text-opacity': ['interpolate', ['linear'], ['zoom'], 16.2, 0, 16.6, 1],
    },
  });
}

const CarMap = forwardRef<CarMapHandle, Props>(function CarMap({ home, car, placing, onCarMoved, onHomeTap, onMe, insets }, ref) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const geolocate = useRef<maplibregl.GeolocateControl | null>(null);
  const homeMarker = useRef<maplibregl.Marker | null>(null);
  const carMarker = useRef<maplibregl.Marker | null>(null);
  const me = useRef<LatLng | null>(null);
  const latest = useRef({ home, car, onCarMoved, onHomeTap, onMe, insets });
  useEffect(() => {
    latest.current = { home, car, onCarMoved, onHomeTap, onMe, insets };
  });

  const lineData = (): Feature | FeatureCollection => {
    const { home: h, car: c } = latest.current;
    return h && c ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [ll(h), ll(c)] } } : { type: 'FeatureCollection', features: [] };
  };

  const frame = () => {
    const map = mapRef.current;
    if (!map) return;
    const pts = [latest.current.home, latest.current.car, me.current].filter((p): p is LatLng => !!p);
    if (pts.length < 2) return void map.easeTo({ center: ll(pts[0] ?? AREA_CENTER), zoom: 16, padding: latest.current.insets?.() ?? PADDING });
    const b = new maplibregl.LngLatBounds();
    for (const p of pts) b.extend(ll(p));
    map.fitBounds(b, { padding: latest.current.insets?.() ?? PADDING, maxZoom: 17, duration: 600 });
  };

  useImperativeHandle(ref, () => ({
    center: () => {
      // The point under the on-screen crosshair (the container's middle). Not getCenter(),
      // which is the middle of the padded area and sits above it.
      const map = mapRef.current;
      if (!map) return null;
      const el = map.getContainer();
      const c = map.unproject([el.clientWidth / 2, el.clientHeight / 2]);
      return { lat: c.lat, lng: c.lng };
    },
    frame,
    flyTo: (p, zoom = 18) => mapRef.current?.easeTo({ center: ll(p), zoom: Math.max(zoom, mapRef.current.getZoom()) }),
    locate: () => {
      const map = mapRef.current;
      if (me.current && map) return void map.easeTo({ center: ll(me.current), zoom: Math.max(17, map.getZoom()), padding: latest.current.insets?.() ?? PADDING });
      try {
        geolocate.current?.trigger();
      } catch {
        // Location permission not granted yet; the browser will ask.
      }
    },
  }));

  // Create the map once.
  useEffect(() => {
    if (!container.current) return;
    const start = latest.current.car ?? latest.current.home ?? AREA_CENTER;
    const look = mapLook();
    const map = new maplibregl.Map({
      container: container.current,
      center: ll(start),
      zoom: 16,
      pitch: look === '3d' ? 55 : 0,
      attributionControl: { compact: true },
    });
    // Set here rather than in the options so the dark style is relit before its first frame.
    map.setStyle(styleUrl(look), { transformStyle: (_prev, next) => (dark() ? night(next) : next) });
    mapRef.current = map;
    collapseAttribution(map);
    const geo = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showUserLocation: true });
    geolocate.current = geo;
    map.addControl(geo, 'top-right');
    geo.on('geolocate', (e: GeolocationPosition) => {
      const first = !me.current;
      me.current = { lat: e.coords.latitude, lng: e.coords.longitude };
      latest.current.onMe(me.current);
      // The control centers on you; on the first fix show you, the car and home together instead.
      if (first && latest.current.car) frame();
    });
    map.on('load', () => {
      map.addSource('route', { type: 'geojson', data: lineData() });
      map.addLayer({
        id: 'route',
        type: 'line',
        source: 'route',
        layout: { 'line-cap': 'round' },
        paint: { 'line-color': LINE(), 'line-width': 4, 'line-opacity': 0.85, 'line-dasharray': [0.1, 2] },
      });
      try {
        if (look === 'satellite') addSatellite(map);
        if (look === '3d') add3dBuildings(map);
        if (look === 'clean') hidePois(map);
        else addPoiLayer(map);
        addHydrants(map);
      } catch (e) {
        console.warn('Map layers failed', e);
      }
      if (latest.current.car) frame();
      try {
        geo.trigger();
      } catch {
        // Fine: the locate button is there.
      }
    });
    return () => {
      map.remove();
      mapRef.current = null;
    };
    // Created once; props flow in through `latest` and the effects below.
  }, []);

  // Home pin.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    homeMarker.current?.remove();
    homeMarker.current = null;
    if (home && placing !== 'home') {
      const el = pin('home-pin', HOME_SVG);
      el.setAttribute('role', 'button');
      el.setAttribute('tabindex', '0');
      el.setAttribute('aria-label', 'Home. Tap to move it.');
      // The pin moves with the map, so panning from it also ends in a click: only count real taps.
      let down: [number, number] | null = null;
      el.addEventListener('pointerdown', (e) => (down = [e.clientX, e.clientY]));
      el.addEventListener('click', (e) => {
        if (!down || Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 8) latest.current.onHomeTap();
      });
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          latest.current.onHomeTap();
        }
      });
      homeMarker.current = new maplibregl.Marker({ element: el }).setLngLat(ll(home)).addTo(map);
    }
    (map.getSource('route') as maplibregl.GeoJSONSource | undefined)?.setData(lineData());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lineData reads `latest`.
  }, [home?.lat, home?.lng, placing]);

  // Car pin (draggable) and the line.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    carMarker.current?.remove();
    carMarker.current = null;
    if (car && placing !== 'car') {
      // Anchored at the pointer's tip: the exact spot is under it, not under the plate.
      const marker = new maplibregl.Marker({ element: pin('car-pin is-dropping', carPinHtml()), anchor: 'bottom', draggable: true }).setLngLat(ll(car)).addTo(map);
      marker.getElement().setAttribute('aria-label', 'Your car. Drag to move it.');
      marker.on('dragstart', () => marker.getElement().classList.add('is-lifted'));
      marker.on('dragend', () => {
        marker.getElement().classList.remove('is-lifted');
        const p = marker.getLngLat();
        latest.current.onCarMoved({ lat: p.lat, lng: p.lng });
      });
      carMarker.current = marker;
    }
    (map.getSource('route') as maplibregl.GeoJSONSource | undefined)?.setData(lineData());
    // eslint-disable-next-line react-hooks/exhaustive-deps -- lineData reads `latest`.
  }, [car?.lat, car?.lng, placing]);

  return <div ref={container} className="car-map" />;
});

export default CarMap;
