export interface LatLon {
  lat: number;
  lon: number;
}

const EARTH_RADIUS_M = 6371008.8;
export const METRES_PER_NM = 1852;
const RAD = Math.PI / 180;

const MERCATOR_RADIUS = 6378137;
/** Half the width of the Web Mercator world, in metres. */
export const MERCATOR_MAX = Math.PI * MERCATOR_RADIUS;

/** Longitude/latitude to Web Mercator (EPSG:3857) metres. */
export function toMercator(lon: number, lat: number): [number, number] {
  const clamped = Math.max(-85.0511, Math.min(85.0511, lat));
  return [MERCATOR_RADIUS * lon * RAD, MERCATOR_RADIUS * Math.log(Math.tan(Math.PI / 4 + (clamped * RAD) / 2))];
}

/** Web Mercator metres back to [longitude, latitude]. */
export function fromMercator(x: number, y: number): [number, number] {
  return [x / MERCATOR_RADIUS / RAD, (2 * Math.atan(Math.exp(y / MERCATOR_RADIUS)) - Math.PI / 2) / RAD];
}

/** Web Mercator metres per CSS pixel at a MapLibre zoom level (512 px world at zoom 0). */
export function mercatorResolution(zoom: number): number {
  return (2 * MERCATOR_MAX) / (512 * 2 ** zoom);
}

/** Smallest signed difference between two bearings, -180..180. */
export function angleDiff(a: number, b: number): number {
  return ((a - b + 540) % 360) - 180;
}

/** Great-circle distance in metres. */
export function distanceM(a: LatLon, b: LatLon): number {
  const dLat = (b.lat - a.lat) * RAD;
  const dLon = (b.lon - a.lon) * RAD;
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_RADIUS_M * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Initial true bearing from a to b, 0-360 degrees. */
export function bearingDeg(a: LatLon, b: LatLon): number {
  const dLon = (b.lon - a.lon) * RAD;
  const y = Math.sin(dLon) * Math.cos(b.lat * RAD);
  const x =
    Math.cos(a.lat * RAD) * Math.sin(b.lat * RAD) -
    Math.sin(a.lat * RAD) * Math.cos(b.lat * RAD) * Math.cos(dLon);
  return (Math.atan2(y, x) / RAD + 360) % 360;
}

export function toNumber(value: unknown): number | undefined {
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value !== 'string' || value.trim() === '') return undefined;
  const n = Number(value);
  return Number.isFinite(n) ? n : undefined;
}

/** A usable position, or undefined. Rejects out-of-range values and the 0,0 "no fix" position. */
export function validPosition(lat: unknown, lon: unknown): LatLon | undefined {
  const la = toNumber(lat);
  const lo = toNumber(lon);
  if (la === undefined || lo === undefined) return undefined;
  if (Math.abs(la) > 90 || Math.abs(lo) > 180) return undefined;
  if (la === 0 && lo === 0) return undefined;
  return { lat: la, lon: lo };
}

/** A heading in 0-360, or undefined. AIS reports 511 for "not available". */
export function validHeading(value: unknown): number | undefined {
  const n = toNumber(value);
  if (n === undefined || n < 0 || n > 360) return undefined;
  return n % 360;
}

const KNOTS_PER_UNIT: Record<string, number> = {
  kn: 1,
  kt: 1,
  kts: 1,
  knots: 1,
  'm/s': 1.943844,
  'km/h': 0.539957,
  kph: 0.539957,
  mph: 0.868976,
};

export function toKnots(value: number | undefined, unit: string | undefined): number | undefined {
  if (value === undefined) return undefined;
  const factor = KNOTS_PER_UNIT[(unit ?? 'kn').trim().toLowerCase()];
  return factor === undefined ? undefined : value * factor;
}

function formatAngle(value: number, degreeDigits: number, positive: string, negative: string): string {
  const abs = Math.abs(value);
  let deg = Math.floor(abs);
  let min = (abs - deg) * 60;
  if (min >= 59.9995) {
    deg += 1;
    min = 0;
  }
  const hemi = value < 0 ? negative : positive;
  return `${String(deg).padStart(degreeDigits, '0')}°${min.toFixed(3).padStart(6, '0')}′${hemi}`;
}

/** Degrees and decimal minutes, the usual chart notation: 20°16.111′S 148°42.981′E */
export function formatPosition(pos: LatLon): string {
  return `${formatAngle(pos.lat, 2, 'N', 'S')} ${formatAngle(pos.lon, 3, 'E', 'W')}`;
}

export function formatBearing(deg: number): string {
  return `${String(Math.round(deg) % 360).padStart(3, '0')}°`;
}

/** Nautical miles, switching to metres below a tenth of a mile. */
export function formatDistance(metres: number): string {
  const nm = metres / METRES_PER_NM;
  if (nm < 0.1) return `${Math.round(metres)} m`;
  return `${nm.toFixed(nm < 10 ? 2 : 1)} nm`;
}

/** Convert an entity-id pattern with `*` wildcards to an anchored RegExp. */
export function globToRegExp(glob: string): RegExp {
  const escaped = glob.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*');
  return new RegExp(`^${escaped}$`);
}
