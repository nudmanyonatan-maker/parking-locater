// Curbside sign glyphs, drawn as paths so they don't wait for the web font.
//   CleaningGlyph: NYC's alternate-side sign, a red P in a circle with a broom for the slash.
//   ParkGlyph:     a parking plate, white P on a colored square (green = go).
//   NoParkGlyph:   a red P in a circle with a slash.
//   HydrantGlyph:  a fire hydrant, stroked like the Lucide icons next to it.
//   CAR_SVG / HOME_SVG: Lucide's car and house, as markup for the map's DOM pins.

interface GlyphProps {
  size?: number;
  className?: string;
}

/** NYC street cleaning: red circle, red P, a broom across it. */
export function CleaningGlyph({ size = 40, className }: GlyphProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <circle cx="20" cy="20" r="16.6" fill="none" style={{ stroke: 'var(--red)' }} strokeWidth="3.2" />
      <path d="M15.6 29.5V10.8h5.7a5.1 5.1 0 0 1 0 10.2h-5.7" fill="none" style={{ stroke: 'var(--red)' }} strokeWidth="3.4" />
      {/* Broom: a plate-colored gap under the handle so it reads over the P. */}
      <path d="M31.2 8.8 16.6 25.4" style={{ stroke: 'var(--surface)' }} strokeWidth="4.4" strokeLinecap="round" />
      <path d="M31.2 8.8 16.6 25.4" style={{ stroke: 'var(--red)' }} strokeWidth="2.3" strokeLinecap="round" />
      <path d="M15 24.4l2.9 2.5-2.2 6.4-7-6z" style={{ fill: 'var(--red)', stroke: 'var(--surface)' }} strokeWidth="1.2" strokeLinejoin="round" />
    </svg>
  );
}

/** White P on a rounded plate; the plate takes `color` (defaults to street-sign green). */
export function ParkGlyph({ size = 24, className, color = 'var(--go-bg)' }: GlyphProps & { color?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect x="1" y="1" width="22" height="22" rx="5" style={{ fill: color }} />
      <rect x="2.6" y="2.6" width="18.8" height="18.8" rx="3.6" fill="none" stroke="rgba(255,255,255,0.6)" strokeWidth="0.9" />
      <path d="M9.4 17.8V6.3h3.7a3.35 3.35 0 0 1 0 6.7H9.4" fill="none" stroke="#fff" strokeWidth="2.5" />
    </svg>
  );
}

/** Red circle-slash over a P: no parking. */
export function NoParkGlyph({ size = 40, className }: GlyphProps) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 40 40" aria-hidden="true" focusable="false">
      <path d="M16 29.5V10.8h5.7a5.1 5.1 0 0 1 0 10.2H16" fill="none" style={{ stroke: 'var(--label)' }} strokeWidth="3.4" />
      <circle cx="20" cy="20" r="16.6" fill="none" style={{ stroke: 'var(--red)' }} strokeWidth="3.2" />
      <path d="M8.3 8.3 31.7 31.7" style={{ stroke: 'var(--red)' }} strokeWidth="3.2" />
    </svg>
  );
}

/** Fire hydrant, 24px grid, currentColor stroke (matches Lucide). */
export function HydrantGlyph({ size = 18, className }: GlyphProps) {
  return (
    <svg
      className={className}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
    >
      <path d="M12 2.5v1.5" />
      <path d="M8 8a4 4 0 0 1 8 0" />
      <path d="M6.5 8h11" />
      <path d="M8 8v11.5M16 8v11.5" />
      <path d="M5.5 21.5h13" />
      <path d="M8 11.5H5.5v3H8M16 11.5h2.5v3H16" />
      <circle cx="12" cy="13" r="1.6" />
    </svg>
  );
}

const STROKE = 'fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"';

/** Lucide "car", white on the green pin. */
export const CAR_SVG = `<svg viewBox="0 0 24 24" width="26" height="26" ${STROKE} aria-hidden="true"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3.7 3.7 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>`;

/** Lucide "house". */
export const HOME_SVG = `<svg viewBox="0 0 24 24" width="18" height="18" ${STROKE} aria-hidden="true"><path d="M15 21v-8a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v8"/><path d="M3 10a2 2 0 0 1 .709-1.528l7-6a2 2 0 0 1 2.582 0l7 6A2 2 0 0 1 21 10v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/></svg>`;

/** The car pin as drawn on the map (CarMap builds the same markup for its marker). */
export function CarPin({ lifted = false }: { lifted?: boolean }) {
  return <div className={`car-pin${lifted ? ' is-lifted' : ''}`} aria-hidden="true" dangerouslySetInnerHTML={{ __html: carPinHtml() }} />;
}

/** Inner markup of the car pin: a green street-sign plate with the car, and a pointer to the exact spot. */
export function carPinHtml(): string {
  return `<span class="car-pin-plate">${CAR_SVG}</span><span class="car-pin-tail"></span>`;
}
