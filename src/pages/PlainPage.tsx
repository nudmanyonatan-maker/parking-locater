// A page with no car on it: the app's plain address, or a link that doesn't open a car.

import type { ReactNode } from 'react';
import { ParkGlyph } from '../components/Glyphs';
import './plain-page.css';

export function PlainPage({ title, children }: { title: string; children: ReactNode }) {
  return (
    <main className="plain-page">
      <div className="plain-plate">
        <ParkGlyph size={48} />
        <h1>{title}</h1>
        <p>{children}</p>
      </div>
    </main>
  );
}
