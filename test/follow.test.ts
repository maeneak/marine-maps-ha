import { describe, expect, it } from 'vitest';
import { entryKey, followOptions, followValue, stubEntity } from '../src/follow';
import type { HassEntity } from '../src/types';

function tracker(entity_id: string, attributes: Record<string, unknown>): HassEntity {
  return {
    entity_id,
    state: 'not_home',
    attributes: { latitude: -20.27, longitude: 148.72, ...attributes },
    last_changed: '',
    last_updated: '',
  };
}

// Trackers as Home Assistant lists them: a phone first, the vessels later.
const states = Object.fromEntries(
  [
    tracker('device_tracker.phone', { friendly_name: 'Phone', altitude: 3 }),
    tracker('device_tracker.tablet', { friendly_name: 'Tablet', course: 90, speed: 0 }),
    tracker('device_tracker.tender', { friendly_name: 'Tender' }),
    tracker('device_tracker.my_boat', { friendly_name: 'My Boat GPS', heading: 112 }),
    tracker('device_tracker.mmsi_999000001_position', { friendly_name: 'MMSI 999000001', heading: 40, mmsi: 999000001 }),
    tracker('person.alex', { friendly_name: 'Alex' }),
    { entity_id: 'sensor.my_boat_latitude', state: '-20.27', attributes: {}, last_changed: '', last_updated: '' },
    { entity_id: 'person.away', state: 'unknown', attributes: { friendly_name: 'Away' }, last_changed: '', last_updated: '' },
  ].map((s) => [s.entity_id, s]),
);

const pair = { latitude_entity: 'sensor.my_boat_latitude', longitude_entity: 'sensor.my_boat_longitude' };
const pairKey = 'sensor.my_boat_latitude|sensor.my_boat_longitude';

describe('entryKey', () => {
  it('uses the entity, or the position sensors when there is no entity', () => {
    expect(entryKey('device_tracker.tablet')).toBe('device_tracker.tablet');
    expect(entryKey({ entity: 'device_tracker.tender', latitude_entity: 'sensor.a' })).toBe('device_tracker.tender');
    expect(entryKey(pair)).toBe(pairKey);
    expect(entryKey({ entity: 'device_tracker.mmsi_*' })).toBeUndefined();
  });
});

describe('stubEntity', () => {
  it('starts a new card with the vessel that reports a heading, not a phone or an AIS target', () => {
    expect(stubEntity(states)).toBe('device_tracker.my_boat');
  });

  it('falls back to the first tracker that is not an AIS target', () => {
    const { ['device_tracker.my_boat']: _, ...rest } = states;
    expect(stubEntity(rest)).toBe('device_tracker.phone');
  });

  it('is empty without trackers', () => {
    expect(stubEntity({})).toBeUndefined();
  });
});

describe('followOptions', () => {
  it('offers the card by name, then every other tracker and person with a position, AIS targets last', () => {
    const opts = followOptions(['device_tracker.phone'], states);
    expect(opts.map((o) => [o.value, o.listed])).toEqual([
      ['device_tracker.phone', true],
      ['person.alex', false],
      ['device_tracker.my_boat', false],
      ['device_tracker.tablet', false],
      ['device_tracker.tender', false],
      ['device_tracker.mmsi_999000001_position', false],
    ]);
    expect(opts[0].label).toBe('Phone');
    expect(opts[2].label).toBe('My Boat GPS (adds it to the card)');
  });

  it('includes vessels given by position sensors', () => {
    const opts = followOptions([{ ...pair, name: 'My Boat' }], states);
    expect(opts[0]).toEqual({ value: pairKey, label: 'My Boat', listed: true });
  });

  it('follows targets a wildcard entry shows without adding them again', () => {
    const opts = followOptions(['device_tracker.my_boat', { entity: 'device_tracker.mmsi_*' }], states);
    const ais = opts.find((o) => o.value === 'device_tracker.mmsi_999000001_position');
    expect(ais).toEqual({ value: 'device_tracker.mmsi_999000001_position', label: 'MMSI 999000001', listed: true });
    expect(opts.at(-1)).toBe(ais);
  });
});

describe('followValue', () => {
  it('turns true into the first vessel listed', () => {
    const entries = [{ entity: 'device_tracker.mmsi_*' }, pair];
    expect(followValue(true, entries)).toBe(pairKey);
    expect(followValue(false, entries)).toBeUndefined();
    expect(followValue('device_tracker.tablet', entries)).toBe('device_tracker.tablet');
  });
});
