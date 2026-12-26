import { describe, expect, it } from 'vitest';
import {
  categoryMark,
  categoryText,
  circleRing,
  currentTracks,
  cycloneFeatures,
  formatWhen,
  nextExpiry,
  nextIssueShort,
  parseCyclones,
  placedPositions,
  spacedOut,
  trackBounds,
  undrawnText,
} from '../src/cyclones';
import { distanceM } from '../src/geo';
// The BOM Marine integration's own snapshot of what it sends, with the areas cut short.
import payload from './fixtures/cyclones.json' with { type: 'json' };

type Loose = Record<string, any>;
const copy = (): Loose => structuredClone(payload) as Loose;
const track = () => parseCyclones(payload).tracks[0];

describe('parseCyclones', () => {
  it('reads what the integration sends without losing anything', () => {
    expect(parseCyclones(payload)).toEqual(payload);
  });

  it('refuses a version it does not know', () => {
    expect(() => parseCyclones({ ...payload, v: 2 })).toThrow();
    expect(() => parseCyclones(null)).toThrow();
    expect(() => parseCyclones({ ...payload, tracks: null })).toThrow();
  });

  it('keeps the rest of a track when part of it is unreadable, and says so', () => {
    const data = copy();
    data.tracks[0].areas[0].polygons = [[['x']]];
    data.tracks[0].positions[1].t = 'soon';
    data.tracks[0].positions[2].lat = 'north';
    data.tracks.push({ id: 'IDQ65003' });
    const read = parseCyclones(data);
    expect(read.complete).toBe(false);
    expect(read.tracks).toHaveLength(1);
    expect(read.tracks[0].areas[0]).toMatchObject({ level: 'warning', polygons: [], undrawn: true });
    expect(read.tracks[0].positions).toHaveLength(payload.tracks[0].positions.length - 1);
    expect(read.tracks[0].positions[1].lat).toBeNull();
    expect(undrawnText(read.tracks[0])).toBe('Not all of the warning zone could be drawn');
  });

  it('is only complete when the integration says it is', () => {
    const data = copy();
    delete data.complete;
    expect(parseCyclones(data).complete).toBe(false);
  });

  it('only ever links to BOM', () => {
    const data = copy();
    for (const url of ['javascript:alert(1)', 'https://www.bom.gov.au.example.com/', null]) {
      data.tracks[0].url = url;
      expect(parseCyclones(data).tracks[0].url).toMatch(/^https:\/\/www\.bom\.gov\.au\//);
    }
  });
});

describe('expiry', () => {
  const expires = Date.parse(payload.tracks[0].expires);

  it('drops a track once it has expired', () => {
    expect(currentTracks([track()], expires - 1)).toHaveLength(1);
    expect(currentTracks([track()], expires)).toHaveLength(0);
    expect(currentTracks([{ ...track(), expires: null }], expires)).toHaveLength(1);
  });

  it('says when to look again', () => {
    expect(nextExpiry([track()], expires - 1000)).toBe(expires);
    expect(nextExpiry([track()], expires)).toBeUndefined();
    expect(nextExpiry([{ ...track(), expires: null }], 0)).toBeUndefined();
  });
});

describe('drawing', () => {
  it('skips a forecast that has no position', () => {
    expect(track().positions).toHaveLength(9);
    expect(placedPositions(track())).toHaveLength(8);
  });

  it('draws the areas, a circle for each position and the track', () => {
    const { features } = cycloneFeatures([track()]);
    const count = (kind: string) => features.filter((f) => f.properties!.kind === kind).length;
    expect([count('warning'), count('watch'), count('likely_track')]).toEqual([1, 1, 1]);
    expect(count('uncertainty')).toBe(8);
    expect(count('track')).toBe(1);
  });

  it('closes a ring that is left open', () => {
    const open = track();
    open.areas = [{ level: 'watch', coast: null, undrawn: false, polygons: [[[[0, 0], [1, 0], [1, 1]]]] }];
    const [area] = cycloneFeatures([open]).features;
    expect((area.geometry as any).coordinates[0][0]).toEqual([[0, 0], [1, 0], [1, 1], [0, 0]]);
  });

  it('makes circles of the right size', () => {
    const ring = circleRing(-15, 145, 90);
    expect(ring[0]).toEqual(ring[ring.length - 1]);
    for (const [lon, lat] of ring) {
      expect(distanceM({ lat: -15, lon: 145 }, { lat, lon }) / 1000).toBeCloseTo(90, 3);
    }
  });

  it('bounds a system by all that is drawn of it', () => {
    const [[west, south], [east, north]] = trackBounds(track())!;
    for (const p of placedPositions(track())) {
      expect(p.lon).toBeGreaterThan(west);
      expect(p.lon).toBeLessThan(east);
      expect(p.lat).toBeGreaterThan(south);
      expect(p.lat).toBeLessThan(north);
    }
    expect(trackBounds({ ...track(), positions: [], areas: [] })).toBeUndefined();
  });

  it('thins out crowded points, keeping the first', () => {
    const points = [0, 5, 20, 25, 41].map((x) => ({ x, y: 0 }));
    expect(spacedOut(points, 16)).toEqual([true, false, true, false, true]);
  });
});

describe('wording', () => {
  it('marks a position by its category', () => {
    expect(['3', 'tropical low', 'ex-tropical cyclone', null].map(categoryMark)).toEqual(['3', 'L', '•', '•']);
    expect(categoryText('3')).toBe('Category 3 cyclone');
    expect(categoryText('tropical low')).toBe('Tropical low');
    expect(categoryText(null)).toBe('Strength not given');
  });

  it('shortens when the next one is due', () => {
    expect(nextIssueShort(payload.tracks[0].next_issue)).toBe('8:00 pm AEST Saturday');
    expect(nextIssueShort('This is the final one.')).toBeNull();
    expect(nextIssueShort(null)).toBeNull();
  });

  it("writes times in the user's clock and zone", () => {
    const hass = (time_format: '12' | '24', time_zone: string) => ({
      locale: { language: 'en-AU', time_format, time_zone: 'server' as const },
      config: { time_zone },
    });
    const when = '2026-12-26T06:57:00+00:00';
    const options = { weekday: 'short', hour: 'numeric', minute: '2-digit' } as const;
    expect(formatWhen(when, hass('24', 'Australia/Brisbane'), options)).toMatch(/Sat.*16:57/);
    expect(formatWhen(when, hass('12', 'Australia/Perth'), options)).toMatch(/Sat.*2:57\s*pm/i);
    // A zone the browser doesn't know falls back to its own.
    expect(formatWhen(when, hass('24', 'Nowhere/Land'), options)).toMatch(/:57/);
  });
});
