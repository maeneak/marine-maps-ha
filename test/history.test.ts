import { describe, expect, it } from 'vitest';
import { capTrack, pointsFromAttributes, pointsFromPair, pruneTrack, thinTrack, type TrackPoint } from '../src/history';

describe('pointsFromAttributes', () => {
  it('reads positions and skips states without a fix', () => {
    const pts = pointsFromAttributes([
      { s: 'home', a: { latitude: -20.9, longitude: 148.7 }, lu: 100 },
      { s: 'unavailable', a: {}, lu: 110 },
      { s: 'not_home', a: { latitude: -20.8, longitude: 148.8 }, lu: 120 },
    ]);
    expect(pts).toEqual([
      { lat: -20.9, lon: 148.7, t: 100_000 },
      { lat: -20.8, lon: 148.8, t: 120_000 },
    ]);
  });

  it('handles a missing entity', () => {
    expect(pointsFromAttributes(undefined)).toEqual([]);
  });
});

describe('pointsFromPair', () => {
  it('pairs latitude and longitude updates that arrive together', () => {
    // Each fix updates latitude, then longitude 0.2 s later.
    const lat = [
      { s: '-20.90', lu: 100 },
      { s: '-20.89', lu: 110 },
      { s: '-20.88', lu: 120 },
    ];
    const lon = [
      { s: '148.70', lu: 100.2 },
      { s: '148.71', lu: 110.2 },
      { s: '148.72', lu: 120.2 },
    ];
    const pts = pointsFromPair(lat, lon);
    // Three fixes, not six: no half-updated "staircase" points.
    expect(pts.map((p) => [p.lat, p.lon])).toEqual([
      [-20.9, 148.7],
      [-20.89, 148.71],
      [-20.88, 148.72],
    ]);
    expect(pts[0].t).toBe(100_200);
  });

  it('still moves when only one coordinate changes', () => {
    const pts = pointsFromPair(
      [{ s: '-20.90', lu: 100 }],
      [
        { s: '148.70', lu: 100 },
        { s: '148.75', lu: 200 },
      ],
    );
    expect(pts.map((p) => [p.lat, p.lon])).toEqual([
      [-20.9, 148.7],
      [-20.9, 148.75],
    ]);
  });

  it('ignores unavailable states and waits for both coordinates', () => {
    const pts = pointsFromPair(
      [
        { s: 'unavailable', lu: 90 },
        { s: '-20.90', lu: 100 },
      ],
      [{ s: '148.70', lu: 150 }],
    );
    expect(pts).toEqual([{ lat: -20.9, lon: 148.7, t: 150_000 }]);
  });
});

describe('track maintenance', () => {
  const line = (n: number): TrackPoint[] =>
    Array.from({ length: n }, (_, i) => ({ lat: -20.9 + i * 0.001, lon: 148.7, t: i * 1000 }));

  it('thins points that are too close together', () => {
    // Points are ~111 m apart; a 200 m threshold keeps every other one.
    const thinned = thinTrack(line(10), 200);
    expect(thinned.length).toBe(5);
    expect(thinned[0].t).toBe(0);
  });

  it('caps length while keeping the newest points intact', () => {
    const capped = capTrack(line(1000), 600);
    expect(capped.length).toBeLessThanOrEqual(600);
    expect(capped[capped.length - 1].t).toBe(999_000);
    expect(capped[capped.length - 2].t).toBe(998_000);
    expect(capped[0].t).toBe(0);
  });

  it('prunes old points and leaves a fresh track untouched', () => {
    const track = line(10);
    expect(pruneTrack(track, 5000).map((p) => p.t)[0]).toBe(5000);
    expect(pruneTrack(track, -1)).toBe(track);
  });
});
