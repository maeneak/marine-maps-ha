import { distanceM, toNumber, validPosition } from './geo';
import type { HomeAssistant } from './types';

export interface TrackPoint {
  lat: number;
  lon: number;
  /** Epoch milliseconds. */
  t: number;
}

/** Compressed state as returned by the `history/history_during_period` websocket command. */
export interface HistoryState {
  s: string;
  a?: Record<string, any>;
  /** Last updated, epoch seconds. */
  lu: number;
}

export type HistoryResult = Record<string, HistoryState[]>;

export function fetchHistory(
  hass: HomeAssistant,
  entityIds: string[],
  start: Date,
  withAttributes: boolean,
): Promise<HistoryResult> {
  return hass.callWS<HistoryResult>({
    type: 'history/history_during_period',
    start_time: start.toISOString(),
    end_time: new Date().toISOString(),
    entity_ids: entityIds,
    include_start_time_state: true,
    significant_changes_only: false,
    minimal_response: false,
    no_attributes: !withAttributes,
  });
}

/** Track from an entity that carries latitude/longitude attributes. */
export function pointsFromAttributes(states: HistoryState[] | undefined): TrackPoint[] {
  const points: TrackPoint[] = [];
  for (const st of states ?? []) {
    const pos = validPosition(st.a?.latitude, st.a?.longitude);
    if (pos) points.push({ ...pos, t: st.lu * 1000 });
  }
  return points;
}

/**
 * Track from separate latitude and longitude sensors.
 *
 * The two sensors update a moment apart, so pairing each change with the other
 * sensor's previous value would draw a staircase. Changes that arrive within
 * `windowMs` of each other are treated as one fix.
 */
export function pointsFromPair(
  latStates: HistoryState[] | undefined,
  lonStates: HistoryState[] | undefined,
  windowMs = 1500,
): TrackPoint[] {
  const events: { t: number; lat?: number; lon?: number }[] = [];
  for (const st of latStates ?? []) {
    const v = toNumber(st.s);
    if (v !== undefined) events.push({ t: st.lu * 1000, lat: v });
  }
  for (const st of lonStates ?? []) {
    const v = toNumber(st.s);
    if (v !== undefined) events.push({ t: st.lu * 1000, lon: v });
  }
  events.sort((a, b) => a.t - b.t);

  const points: TrackPoint[] = [];
  let lat: number | undefined;
  let lon: number | undefined;
  let groupStart = -Infinity;
  let groupEnd = 0;
  let open = false;

  const flush = () => {
    if (!open) return;
    open = false;
    const pos = validPosition(lat, lon);
    if (pos) points.push({ ...pos, t: groupEnd });
  };

  for (const ev of events) {
    if (ev.t - groupStart > windowMs) {
      flush();
      groupStart = ev.t;
    }
    if (ev.lat !== undefined) lat = ev.lat;
    if (ev.lon !== undefined) lon = ev.lon;
    groupEnd = ev.t;
    open = true;
  }
  flush();
  return points;
}

/** Drop points closer than `minDistanceM` to the previously kept point. */
export function thinTrack(points: TrackPoint[], minDistanceM: number): TrackPoint[] {
  const out: TrackPoint[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (!last || distanceM(last, p) >= minDistanceM) out.push(p);
  }
  return out;
}

/** Keep a track under `max` points by halving the detail of its older half. */
export function capTrack(points: TrackPoint[], max: number): TrackPoint[] {
  let out = points;
  while (out.length > max && out.length > 4) {
    const half = Math.floor(out.length / 2);
    out = out.filter((_, i) => i >= half || i % 2 === 0);
  }
  return out;
}

/** Remove points older than `cutoff` (epoch ms). Returns the same array when nothing is dropped. */
export function pruneTrack(points: TrackPoint[], cutoff: number): TrackPoint[] {
  let i = 0;
  while (i < points.length && points[i].t < cutoff) i++;
  return i === 0 ? points : points.slice(i);
}
