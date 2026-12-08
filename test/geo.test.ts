import { describe, expect, it } from 'vitest';
import {
  angleDiff,
  bearingDeg,
  distanceM,
  formatBearing,
  formatDistance,
  formatPosition,
  fromMercator,
  globToRegExp,
  toKnots,
  toMercator,
  validHeading,
  validPosition,
} from '../src/geo';

const start = { lat: -20, lon: 148 };
const end = { lat: -19.8, lon: 148.2 };

describe('distance and bearing', () => {
  it('measures 0.2° north and east of 20° S as about 16.5 nm to the north-east', () => {
    const nm = distanceM(start, end) / 1852;
    expect(nm).toBeGreaterThan(16.2);
    expect(nm).toBeLessThan(16.8);
    const brg = bearingDeg(start, end);
    expect(brg).toBeGreaterThan(40);
    expect(brg).toBeLessThan(46);
  });

  it('gives cardinal bearings', () => {
    expect(bearingDeg({ lat: 0, lon: 0 }, { lat: 1, lon: 0 })).toBeCloseTo(0);
    expect(bearingDeg({ lat: 0, lon: 0 }, { lat: 0, lon: 1 })).toBeCloseTo(90);
    expect(bearingDeg({ lat: 0, lon: 0 }, { lat: -1, lon: 0 })).toBeCloseTo(180);
    expect(bearingDeg({ lat: 0, lon: 0 }, { lat: 0, lon: -1 })).toBeCloseTo(270);
  });

  it('takes the short way round between bearings', () => {
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(350, 10)).toBe(-20);
    expect(angleDiff(180, 180)).toBe(0);
  });
});

describe('formatting', () => {
  it('writes positions as degrees and decimal minutes', () => {
    expect(formatPosition({ lat: -20.268512, lon: 148.716342 })).toBe('20°16.111′S 148°42.981′E');
    expect(formatPosition({ lat: 5.5, lon: -3.25 })).toBe('05°30.000′N 003°15.000′W');
  });

  it('does not show 60 minutes when rounding up', () => {
    expect(formatPosition({ lat: 9.99999999, lon: 0 })).toBe('10°00.000′N 000°00.000′E');
  });

  it('pads bearings to three digits', () => {
    expect(formatBearing(5.4)).toBe('005°');
    expect(formatBearing(359.7)).toBe('000°');
  });

  it('switches to metres for short distances', () => {
    expect(formatDistance(120)).toBe('120 m');
    expect(formatDistance(1852 * 2.5)).toBe('2.50 nm');
    expect(formatDistance(1852 * 25)).toBe('25.0 nm');
  });
});

describe('input validation', () => {
  it('rejects unusable positions', () => {
    expect(validPosition('-20.9', '148.7')).toEqual({ lat: -20.9, lon: 148.7 });
    expect(validPosition(0, 0)).toBeUndefined();
    expect(validPosition('unavailable', '148.7')).toBeUndefined();
    expect(validPosition(91, 10)).toBeUndefined();
    expect(validPosition(undefined, undefined)).toBeUndefined();
  });

  it('treats the AIS "not available" heading as missing', () => {
    expect(validHeading(511)).toBeUndefined();
    expect(validHeading('199.8')).toBe(199.8);
    expect(validHeading(360)).toBe(0);
    expect(validHeading('unknown')).toBeUndefined();
  });

  it('converts speeds to knots', () => {
    expect(toKnots(10, 'kn')).toBe(10);
    expect(toKnots(10, undefined)).toBe(10);
    expect(toKnots(10, 'm/s')).toBeCloseTo(19.438, 2);
    expect(toKnots(10, 'km/h')).toBeCloseTo(5.4, 2);
    expect(toKnots(10, 'furlongs')).toBeUndefined();
    expect(toKnots(undefined, 'kn')).toBeUndefined();
  });
});

describe('helpers', () => {
  it('matches entity ids against wildcards', () => {
    const re = globToRegExp('device_tracker.mmsi_*_position');
    expect(re.test('device_tracker.mmsi_999000001_position')).toBe(true);
    expect(re.test('device_tracker.mmsi_999000001')).toBe(false);
    // The dot is literal, not "any character".
    expect(re.test('device_trackerXmmsi_1_position')).toBe(false);
  });

  it('round-trips Web Mercator', () => {
    const [x, y] = toMercator(start.lon, start.lat);
    // 6378137 m × 148° in radians
    expect(x).toBeCloseTo(16475285, -1);
    const [lon, lat] = fromMercator(x, y);
    expect(lon).toBeCloseTo(start.lon, 6);
    expect(lat).toBeCloseTo(start.lat, 6);
  });
});
