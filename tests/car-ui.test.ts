import { describe, expect, it } from 'vitest';
import {
  cleaningAt,
  cleaningNear,
  formatAge,
  formatDistance,
  haversineMeters,
  hydrantNear,
  hydrants,
  hydrantText,
  longestFree,
  moveByFor,
  moveByStatus,
  noMoveByText,
  untilText,
  walkMinutes,
  walkUrl,
  whenText,
} from '../src/lib/car';

const CORNER = { lat: 40.844505, lng: -73.940865 }; // on Fort Washington Ave, between W 171st and W 172nd
const wed10 = Date.parse('2026-10-07T14:00:00Z'); // Wed 10:00 AM in New York

describe('car helpers', () => {
  it('formats distances and the walking link', () => {
    expect(formatDistance(100)).toBe('328 ft');
    expect(formatDistance(800)).toBe('0.5 mi');
    expect(haversineMeters({ lat: 40.85, lng: -73.93 }, { lat: 40.851, lng: -73.93 })).toBeCloseTo(111.2, 0);
    expect(walkUrl({ lat: 40.85, lng: -73.93 })).toBe('https://maps.apple.com/?daddr=40.85,-73.93&dirflg=w');
  });
  it('says when in New York time', () => {
    expect(whenText(Date.parse('2026-10-07T15:30:00Z'), wed10)).toBe('Today 11:30 AM');
    expect(whenText(Date.parse('2026-10-08T12:00:00Z'), wed10)).toBe('Tomorrow 8 AM');
    expect(whenText(Date.parse('2026-10-09T15:30:00Z'), wed10)).toBe('Fri 11:30 AM');
    expect(moveByStatus({ moveBy: wed10 + 20 * 60_000 }, wed10)).toEqual({ text: 'Move by Today 10:20 AM', tone: 'soon' });
    expect(moveByStatus({ moveBy: wed10 - 60_000 }, wed10)?.tone).toBe('late');
    expect(moveByStatus({ moveBy: null }, wed10)).toBeNull();
  });
  it('counts down to the move-by time', () => {
    const min = 60_000;
    expect(untilText(wed10 + 25 * min, wed10)).toBe('in 25 min');
    expect(untilText(wed10 + 30_000, wed10)).toBe('in 1 min');
    expect(untilText(wed10 + 190 * min, wed10)).toBe('in 3 h 10 min');
    expect(untilText(wed10 + 180 * min, wed10)).toBe('in 3 h');
    expect(untilText(wed10 + 14 * 60 * min + 5 * min, wed10)).toBe('in 14 h');
    expect(untilText(wed10 + 26 * 60 * min, wed10)).toBe('in 1 day 2 h');
    expect(untilText(wed10 + 24 * 60 * min, wed10)).toBe('in 1 day');
    expect(untilText(wed10 + 100 * 60 * min, wed10)).toBe('in 4 days');
    expect(untilText(wed10, wed10)).toBeNull();
    expect(untilText(wed10 - min, wed10)).toBeNull();
  });
  it('estimates the walk', () => {
    expect(walkMinutes(10)).toBe(1);
    expect(walkMinutes(320)).toBe(5);
  });
});

describe('street cleaning for the car', () => {
  it('finds the block, its schedule and the move-by time', () => {
    const c = cleaningAt(CORNER, wed10)!;
    expect(c.label).toMatch(/^Fort Washington Ave, (east|west) side \(171st–172nd\)$/);
    expect(c.schedule).toMatch(/^(Thu|Fri) 11:30 AM–1 PM$/);
    expect(c.others).toHaveLength(1);
    const { moveBy, faceId } = moveByFor(CORNER, wed10);
    expect(faceId).toBe(c.face.id);
    expect(moveBy).toBe(c.next!.start);
  });
  it('switches sides when asked', () => {
    const c = cleaningAt(CORNER, wed10)!;
    const other = cleaningAt(CORNER, wed10, c.others[0]!.id)!;
    expect(other.face.id).toBe(c.others[0]!.id);
    expect(other.schedule).not.toBe(c.schedule);
  });
  it('gives up far from any cleaning sign', () => {
    expect(cleaningAt({ lat: 40.78, lng: -73.97 }, wed10)).toBeNull();
    expect(moveByFor({ lat: 40.78, lng: -73.97 }, wed10)).toEqual({ moveBy: null, faceId: null });
  });
  it('never says there is no street cleaning when it just does not know', () => {
    expect(noMoveByText(null)).toEqual({ main: 'Check the signs', sub: 'No street-cleaning info for this spot' });
    const c = cleaningAt(CORNER, wed10)!;
    expect(noMoveByText({ ...c, schedule: null, next: null })).toEqual({ main: 'Check the signs', sub: "Can't read this block's cleaning times" });
    expect(noMoveByText(c).sub).toMatch(/^Cleaning here: (Thu|Fri) 11:30 AM–1 PM$/);
  });
  it('lists the sides around a place and the one free the longest', () => {
    const rows = cleaningNear(CORNER, wed10);
    expect(rows.length).toBeGreaterThanOrEqual(2);
    expect(rows.some((r) => r.label.startsWith('Fort Washington Ave'))).toBe(true);
    const best = longestFree(rows)!;
    for (const r of rows) if (r.next && !r.next.active) expect(best.next!.start).toBeGreaterThanOrEqual(r.next.start);
  });
});

describe('fire hydrants by the car', () => {
  const h = hydrants[0]!;
  it('has the hydrants around the area', () => {
    expect(hydrants.length).toBeGreaterThan(300);
    expect(hydrants.filter((p) => haversineMeters(p, CORNER) < 150).length).toBeGreaterThan(3);
  });
  it('warns when parked next to one and says how close', () => {
    expect(hydrantNear(h)).toMatchObject({ at: h, meters: 0, tone: 'late' });
    const near = hydrantNear({ lat: h.lat + 6 / 111_320, lng: h.lng })!; // 6 m north
    expect(near.meters).toBeLessThanOrEqual(6.1);
    expect(near.tone).toBe(near.meters > 3.8 ? 'soon' : 'late');
    expect(hydrantText({ meters: 6, tone: 'soon' })).toBe('Hydrant ~20 ft away');
    expect(hydrantText({ meters: 1, tone: 'late' })).toBe('Hydrant only ~3 ft away');
  });
  it('stays quiet away from hydrants', () => {
    expect(hydrantNear({ lat: 40.85, lng: -73.95 })).toBeNull(); // the Hudson
  });
});

describe('formatAge', () => {
  it('says how long ago, coarsening as it grows', () => {
    expect(formatAge(null)).toBe('never');
    expect(formatAge(2)).toBe('just now');
    expect(formatAge(18)).toBe('18 sec ago');
    expect(formatAge(185)).toBe('3 min ago');
    expect(formatAge(7300)).toBe('2 hr ago');
    expect(formatAge(200_000)).toBe('2 d ago');
  });
});
