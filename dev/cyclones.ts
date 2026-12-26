// A made-up cyclone off the Whitsundays, in the shape the BOM Marine integration sends.
import type { CycloneArea, CyclonesPayload } from '../src/cyclones';

const HOUR = 3600_000;
const at = (hours: number) => new Date(Math.floor(Date.now() / HOUR) * HOUR + hours * HOUR).toISOString();
const box = (west: number, south: number, east: number, north: number): CycloneArea['polygons'] => [
  [[[west, south], [east, south], [east, north], [west, north], [west, south]]],
];
const PATH: [number, number, number, number, string][] = [
  [-2, -17.2, 152.4, 40, 'tropical low'],
  [4, -17.6, 151.9, 60, 'tropical low'],
  [10, -18.1, 151.3, 75, '1'],
  [22, -19, 150.2, 95, '2'],
  [34, -19.9, 149.1, 130, '3'],
  [46, -20.6, 147.8, 180, 'tropical low'],
];

/** `complete` false imitates BOM not answering; `drawn` false, a warning zone that can't be read. */
export function sampleCyclones({ complete = true, drawn = true, tracks = true } = {}): CyclonesPayload {
  return {
    v: 1,
    followed: true,
    complete,
    tracks: tracks
      ? [
          {
            id: 'SAMPLE',
            system: 'SAMPLE_01U',
            name: 'Tropical Low SAMPLE',
            headline: 'A made-up system for testing.',
            movement: 'southwest at 12 kilometres per hour',
            issued: at(-1),
            expires: at(7),
            next_issue: 'The next Forecast Track Map will be issued by 11:00 pm AEST Saturday',
            url: 'https://www.bom.gov.au/',
            positions: [
              ...PATH.map(([t, lat, lon, uncertainty_km, category]) => ({ t: at(t), lat, lon, uncertainty_km, category })),
              { t: at(70), lat: null, lon: null, uncertainty_km: null, category: 'tropical low' },
            ],
            areas: [
              {
                level: 'warning',
                coast: 'Bowen to Mackay, including the Whitsunday Islands.',
                polygons: drawn ? box(148, -21.1, 149.2, -20) : [],
                undrawn: !drawn,
              },
              { level: 'watch', coast: 'Ayr to Bowen.', polygons: box(147.3, -20, 148.3, -19.5), undrawn: false },
              { level: 'likely_track', coast: null, polygons: box(146, -22, 153, -16.5), undrawn: false },
            ],
          },
        ]
      : [],
  };
}
