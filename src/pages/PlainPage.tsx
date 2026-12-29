// A page with no car on it: the app's plain address, or a link that doesn't open a car.

import type { ReactNode } from 'react';
import { ParkGlyph } from '../components/Glyphs';
import './plain-page.css';

interface Props {
  title: string;
  children?: ReactNode;
  action?: { label: string; onClick: () => void };
  /** Passing by: only shows if it lasts, so it doesn't flash. */
  quiet?: boolean;
}

export function PlainPage({ title, children, action, quiet }: Props) {
  return (
    <main className={`plain-page${quiet ? ' is-quiet' : ''}`}>
      <div className="plain-plate">
        <ParkGlyph size={48} />
        <h1>{title}</h1>
        {children && <p>{children}</p>}
        {action && (
          <button type="button" className="btn btn-primary btn-block" onClick={action.onClick}>
            {action.label}
          </button>
        )}
      </div>
    </main>
  );
}
