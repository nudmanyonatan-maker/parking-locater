// Street cleaning on the blocks around home: when each side is cleaned next,
// and which side you can leave a car on the longest.

import { betweenText, prettyStreet, sideWord } from '../../shared/cleaning';
import { cleaningNear, getHome, longestFree, whenText } from '../lib/car';
import { CleaningGlyph } from './Glyphs';
import './street-cleaning.css';

const timeOf = (ms: number, now: number) => whenText(ms, now).replace(/^(Today|Tomorrow|[A-Z][a-z]{2}) /, '');
const dayOf = (ms: number, now: number) => whenText(ms, now).split(' ')[0];

export function StreetCleaningCard({ now }: { now: number }) {
  const rows = cleaningNear(getHome(), now);
  if (!rows.length) return null;
  const best = longestFree(rows);
  return (
    <section className="sc card" aria-labelledby="sc-title">
      <header className="sc-head">
        <CleaningGlyph size={28} />
        <h2 id="sc-title">Street cleaning near home</h2>
      </header>
      {best?.next && (
        <p className="sc-best">
          <strong>
            {prettyStreet(best.face.street)}, {sideWord(best.face)} side
          </strong>{' '}
          stays clean the longest: until {whenText(best.next.start, now)}.
        </p>
      )}
      <ul>
        {rows.map((r) => (
          <li key={r.face.id} className={r.next?.active ? 'sc-now' : r === best ? 'sc-top' : undefined}>
            <div className="sc-where">
              <strong>
                {prettyStreet(r.face.street)}, {sideWord(r.face)} side
              </strong>
              <span>
                {betweenText(r.face)}. {r.schedule}
              </span>
            </div>
            <div className="sc-when">
              {r.next ? (
                r.next.active ? (
                  <>
                    <strong>Now</strong>
                    <span>until {timeOf(r.next.end, now)}</span>
                  </>
                ) : (
                  <>
                    <strong>{dayOf(r.next.start, now)}</strong>
                    <span>{timeOf(r.next.start, now)}</span>
                  </>
                )
              ) : (
                <span>Not posted</span>
              )}
            </div>
          </li>
        ))}
      </ul>
      <p className="sc-note">From NYC DOT signs. Suspended on holidays, so check @NYCASP.</p>
    </section>
  );
}
