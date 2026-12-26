import type { Feature, FeatureCollection, LineString, MultiPolygon, Polygon } from 'geojson';
import type { HomeAssistant } from './types';

/**
 * Tropical cyclone tracks from the BOM Marine integration (`bom_marine`), and
 * how they read on the map.
 *
 * People may act on this in an emergency, so whatever is missing is said to be
 * missing: an empty map must never pass for "no cyclone".
 */

/** The version of `bom_marine/subscribe_cyclones` this card reads. */
export const PAYLOAD_VERSION = 1;

export type AreaLevel = 'warning' | 'watch' | 'likely_track';

export interface CyclonePosition {
  t: string;
  /** Null where BOM's forecast is too uncertain to give a position. */
  lat: number | null;
  lon: number | null;
  uncertainty_km: number | null;
  /** `1` to `5` for a cyclone, or BOM's words for something less, such as `tropical low`. */
  category: string | null;
}

export interface CycloneArea {
  level: AreaLevel;
  /** The coast it covers, as BOM words it. */
  coast: string | null;
  /** Coordinates of a GeoJSON MultiPolygon. */
  polygons: MultiPolygon['coordinates'];
  /** BOM has more of this area than could be read. */
  undrawn: boolean;
}

export interface CycloneTrack {
  id: string;
  system: string | null;
  name: string | null;
  headline: string | null;
  movement: string | null;
  issued: string | null;
  expires: string | null;
  /** BOM's sentence saying when the next one is due. */
  next_issue: string | null;
  url: string;
  /** Where BOM last found it, then the forecast. */
  positions: CyclonePosition[];
  areas: CycloneArea[];
}

export interface CyclonesPayload {
  v: typeof PAYLOAD_VERSION;
  /** False when none of the integration's locations is where cyclones reach. */
  followed: boolean;
  /** False when a system or an area can be missing. */
  complete: boolean;
  tracks: CycloneTrack[];
}

const LEVELS: AreaLevel[] = ['likely_track', 'watch', 'warning'];

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;
const text = (value: unknown): string | null => (typeof value === 'string' && value ? value : null);
const num = (value: unknown): number | null =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;
const time = (value: unknown): string | null =>
  typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? value : null;

/**
 * Read what the integration pushed. Throws if it is not a version this card
 * knows. A part of a track that can't be read makes the whole incomplete
 * rather than losing the rest.
 */
export function parseCyclones(data: unknown): CyclonesPayload {
  if (!isObject(data) || data.v !== PAYLOAD_VERSION || !Array.isArray(data.tracks)) {
    throw new Error('unknown cyclone data');
  }
  let complete = data.complete === true;
  const tracks: CycloneTrack[] = [];
  for (const raw of data.tracks as unknown[]) {
    if (!isObject(raw) || !text(raw.id) || !Array.isArray(raw.positions) || !Array.isArray(raw.areas)) {
      complete = false;
      continue;
    }
    const positions: CyclonePosition[] = [];
    for (const p of raw.positions as unknown[]) {
      const t = isObject(p) ? time(p.t) : null;
      if (!isObject(p) || !t) {
        complete = false;
        continue;
      }
      const [lat, lon] = [num(p.lat), num(p.lon)];
      const placed = lat !== null && lon !== null && Math.abs(lat) <= 90 && Math.abs(lon) <= 180;
      positions.push({
        t,
        lat: placed ? lat : null,
        lon: placed ? lon : null,
        uncertainty_km: num(p.uncertainty_km),
        category: text(p.category),
      });
    }
    const areas: CycloneArea[] = [];
    for (const a of raw.areas as unknown[]) {
      if (!isObject(a) || !LEVELS.includes(a.level as AreaLevel)) {
        complete = false;
        continue;
      }
      const readable = isMultiPolygon(a.polygons);
      areas.push({
        level: a.level as AreaLevel,
        coast: text(a.coast),
        polygons: readable ? (a.polygons as MultiPolygon['coordinates']) : [],
        undrawn: a.undrawn === true || !readable,
      });
    }
    tracks.push({
      id: text(raw.id)!,
      system: text(raw.system),
      name: text(raw.name),
      headline: text(raw.headline),
      movement: text(raw.movement),
      issued: time(raw.issued),
      expires: time(raw.expires),
      next_issue: text(raw.next_issue),
      url: bomUrl(raw.url),
      positions,
      areas,
    });
  }
  return { v: PAYLOAD_VERSION, followed: data.followed === true, complete, tracks };
}

function isMultiPolygon(value: unknown): boolean {
  return (
    Array.isArray(value) &&
    value.every(
      (polygon) =>
        Array.isArray(polygon) &&
        polygon.length > 0 &&
        polygon.every(
          (ring) =>
            Array.isArray(ring) &&
            ring.length >= 3 &&
            ring.every((point) => Array.isArray(point) && num(point[0]) !== null && num(point[1]) !== null),
        ),
    )
  );
}

const BOM_CYCLONES = 'https://www.bom.gov.au/weather-and-climate/specialised-forecasts-and-observations/tropical-cyclone';

/** The link to follow for the real thing: only ever to BOM. */
function bomUrl(value: unknown): string {
  return typeof value === 'string' && value.startsWith('https://www.bom.gov.au/') ? value : BOM_CYCLONES;
}

/** The tracks that have not expired. An expired one is never shown as current. */
export function currentTracks(tracks: CycloneTrack[], now: number): CycloneTrack[] {
  return tracks.filter((t) => t.expires === null || Date.parse(t.expires) > now);
}

/** When the next track expires, in milliseconds, if one does. */
export function nextExpiry(tracks: CycloneTrack[], now: number): number | undefined {
  const times = tracks.flatMap((t) => (t.expires ? [Date.parse(t.expires)] : [])).filter((t) => t > now);
  return times.length ? Math.min(...times) : undefined;
}

export type PlacedPosition = CyclonePosition & { lat: number; lon: number };

export function placedPositions(track: CycloneTrack): PlacedPosition[] {
  return track.positions.filter((p): p is PlacedPosition => p.lat !== null && p.lon !== null);
}

// ------------------------------------------------------------------ geometry

const EARTH_RADIUS_KM = 6371.0088;
const RAD = Math.PI / 180;

/** A circle on the ground, as a closed ring of [longitude, latitude]. */
export function circleRing(lat: number, lon: number, radiusKm: number, steps = 64): [number, number][] {
  const d = radiusKm / EARTH_RADIUS_KM;
  const phi = lat * RAD;
  const ring: [number, number][] = [];
  for (let i = 0; i < steps; i++) {
    const bearing = (2 * Math.PI * i) / steps;
    const phi2 = Math.asin(Math.sin(phi) * Math.cos(d) + Math.cos(phi) * Math.sin(d) * Math.cos(bearing));
    const dLon = Math.atan2(
      Math.sin(bearing) * Math.sin(d) * Math.cos(phi),
      Math.cos(d) - Math.sin(phi) * Math.sin(phi2),
    );
    ring.push([lon + dLon / RAD, phi2 / RAD]);
  }
  ring.push(ring[0]);
  return ring;
}

type Shapes = Polygon | MultiPolygon | LineString;

/** Everything drawn as lines and fills: areas, uncertainty circles and the track itself. */
export function cycloneFeatures(tracks: CycloneTrack[]): FeatureCollection<Shapes> {
  const features: Feature<Shapes>[] = [];
  for (const track of tracks) {
    for (const area of track.areas) {
      if (!area.polygons.length) continue;
      features.push({
        type: 'Feature',
        properties: { kind: area.level, track: track.id },
        geometry: { type: 'MultiPolygon', coordinates: area.polygons.map((polygon) => polygon.map(closed)) },
      });
    }
    const placed = placedPositions(track);
    for (const p of placed) {
      if (!p.uncertainty_km || p.uncertainty_km <= 0) continue;
      features.push({
        type: 'Feature',
        properties: { kind: 'uncertainty', track: track.id },
        geometry: { type: 'Polygon', coordinates: [circleRing(p.lat, p.lon, p.uncertainty_km)] },
      });
    }
    if (placed.length >= 2) {
      features.push({
        type: 'Feature',
        properties: { kind: 'track', track: track.id },
        geometry: { type: 'LineString', coordinates: placed.map((p) => [p.lon, p.lat]) },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

function closed(ring: number[][]): number[][] {
  const [first, last] = [ring[0], ring[ring.length - 1]];
  return first[0] === last[0] && first[1] === last[1] ? ring : [...ring, first];
}

/** The box around a system: its track, its circles and its areas. */
export function trackBounds(track: CycloneTrack): [[number, number], [number, number]] | undefined {
  const points: number[][] = cycloneFeatures([track]).features.flatMap(({ geometry: g }) =>
    g.type === 'MultiPolygon' ? g.coordinates.flat(2) : g.type === 'Polygon' ? g.coordinates.flat(1) : g.coordinates,
  );
  for (const p of placedPositions(track)) points.push([p.lon, p.lat]);
  if (!points.length) return undefined;
  const lons = points.map((p) => p[0]);
  const lats = points.map((p) => p[1]);
  return [
    [Math.min(...lons), Math.min(...lats)],
    [Math.max(...lons), Math.max(...lats)],
  ];
}

/** Which points are at least `gap` pixels from every one already kept, taking them in order. */
export function spacedOut(points: { x: number; y: number }[], gap: number): boolean[] {
  const kept: { x: number; y: number }[] = [];
  return points.map((p) => {
    const clear = kept.every((k) => Math.hypot(k.x - p.x, k.y - p.y) >= gap);
    if (clear) kept.push(p);
    return clear;
  });
}

// ----------------------------------------------------------------- wording

/** What goes in a position's marker: the category, or a letter for something less. */
export function categoryMark(category: string | null): string {
  if (category && /^[1-5]$/.test(category)) return category;
  return category && /\blow\b/i.test(category) ? 'L' : '•';
}

export function categoryText(category: string | null): string {
  if (!category) return 'Strength not given';
  if (/^[1-5]$/.test(category)) return `Category ${category} cyclone`;
  return category.charAt(0).toUpperCase() + category.slice(1);
}

export const AREA_NAMES: Record<AreaLevel, string> = {
  warning: 'Warning zone',
  watch: 'Watch zone',
  likely_track: 'Likely track',
};

/** The end of BOM's sentence, for where the whole of it is too long: "8:00 pm AEST Saturday". */
export function nextIssueShort(sentence: string | null): string | null {
  return sentence?.match(/\bissued\s+(?:by|at)\s+(.+?)\.?$/i)?.[1] ?? null;
}

/** The parts of a system's areas that could not be drawn, in words. */
export function undrawnText(track: CycloneTrack): string | null {
  const names = track.areas.filter((a) => a.undrawn).map((a) => AREA_NAMES[a.level].toLowerCase());
  if (!names.length) return null;
  return `Not all of the ${names.join(' and the ')} could be drawn`;
}

/** A date and time in the user's language, clock setting and time zone. */
export function formatWhen(
  when: string,
  hass: Pick<HomeAssistant, 'locale' | 'config'> | undefined,
  options: Intl.DateTimeFormatOptions,
): string {
  const locale = hass?.locale;
  const format = locale?.time_format;
  const full: Intl.DateTimeFormatOptions = {
    ...options,
    hour12: format === '12' ? true : format === '24' ? false : undefined,
    timeZone: locale?.time_zone === 'server' ? hass?.config?.time_zone : undefined,
  };
  try {
    return new Intl.DateTimeFormat(format === 'system' ? undefined : locale?.language, full).format(new Date(when));
  } catch {
    return new Intl.DateTimeFormat(undefined, options).format(new Date(when));
  }
}
