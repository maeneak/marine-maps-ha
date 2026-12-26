import { Marker, type GeoJSONSource, type LayerSpecification, type Map as MlMap } from 'maplibre-gl';
import {
  AREA_NAMES,
  categoryMark,
  categoryText,
  cycloneFeatures,
  placedPositions,
  spacedOut,
  type AreaLevel,
  type CycloneTrack,
  type PlacedPosition,
} from './cyclones';

const SOURCE = 'mm-cyclones';
/** The lowest of the layers: charts go beneath it. */
export const CYCLONES_BOTTOM = 'mm-cyclones-likely_track';

/** BOM's own colours: dark orange for a warning, light orange for a watch, grey for the likely track. */
export const AREA_COLORS: Record<AreaLevel, string> = {
  warning: '#d9480f',
  watch: '#ffa94d',
  likely_track: '#6b7280',
};
/** Strong enough to see from afar, and faint enough close in to read the chart beneath. */
const FILL_OPACITY: Record<AreaLevel, [far: number, near: number]> = {
  warning: [0.45, 0.1],
  watch: [0.45, 0.1],
  likely_track: [0.2, 0.04],
};
const [FAR_ZOOM, NEAR_ZOOM] = [6, 10];
const INK = '#1d2b36';
/** Pixels between two markers, or a label and the marker before it, for both to be shown. */
const MARKER_GAP = 16;
const LABEL_GAP = 64;

function layers(): LayerSpecification[] {
  const only = (kind: string): ['==', ['get', string], string] => ['==', ['get', 'kind'], kind];
  const area = (level: AreaLevel): LayerSpecification[] => [
    {
      id: `${SOURCE}-${level}`,
      type: 'fill',
      source: SOURCE,
      filter: only(level),
      paint: {
        'fill-color': AREA_COLORS[level],
        'fill-opacity': ['interpolate', ['linear'], ['zoom'], FAR_ZOOM, FILL_OPACITY[level][0], NEAR_ZOOM, FILL_OPACITY[level][1]],
      },
    },
    {
      id: `${SOURCE}-${level}-edge`,
      type: 'line',
      source: SOURCE,
      filter: only(level),
      layout: { 'line-join': 'round' },
      paint: { 'line-color': AREA_COLORS[level], 'line-width': 1.5, 'line-opacity': 0.9 },
    },
  ];
  return [
    ...area('likely_track'),
    ...area('watch'),
    ...area('warning'),
    {
      id: `${SOURCE}-uncertainty`,
      type: 'line',
      source: SOURCE,
      filter: only('uncertainty'),
      paint: { 'line-color': INK, 'line-width': 1, 'line-opacity': 0.45, 'line-dasharray': [3, 3] },
    },
    {
      id: `${SOURCE}-track-casing`,
      type: 'line',
      source: SOURCE,
      filter: only('track'),
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': '#ffffff', 'line-width': 5, 'line-opacity': 0.7 },
    },
    {
      id: `${SOURCE}-track`,
      type: 'line',
      source: SOURCE,
      filter: only('track'),
      layout: { 'line-join': 'round' },
      paint: { 'line-color': INK, 'line-width': 2.5, 'line-dasharray': [2, 1.5] },
    },
  ];
}

export interface CycloneLayerOptions {
  /** Id of the style layer to draw beneath. */
  before: string;
  /** The label beside a position: its day and time. */
  label: (position: PlacedPosition) => string;
  onSelect: (track: CycloneTrack, position: PlacedPosition) => void;
}

/** Draws cyclone tracks: areas and lines on the map, and a marker at each position. */
export class CycloneLayer {
  private _markers: { marker: Marker; el: HTMLElement; position: PlacedPosition }[] = [];
  private _shown = '';
  private readonly _onZoom = () => this._declutter();

  constructor(
    private readonly _map: MlMap,
    private readonly _opts: CycloneLayerOptions,
  ) {}

  add(): void {
    this._map.addSource(SOURCE, { type: 'geojson', data: cycloneFeatures([]) });
    for (const layer of layers()) this._map.addLayer(layer, this._opts.before);
    this._map.on('zoom', this._onZoom);
  }

  remove(): void {
    this._map.off('zoom', this._onZoom);
    this._clear();
    for (const { id } of layers()) if (this._map.getLayer(id)) this._map.removeLayer(id);
    if (this._map.getSource(SOURCE)) this._map.removeSource(SOURCE);
    this._shown = '';
  }

  /** Draw these tracks in place of the last ones. None clears the map. */
  show(tracks: CycloneTrack[]): void {
    const shown = JSON.stringify(tracks);
    if (shown === this._shown) return;
    this._shown = shown;
    (this._map.getSource(SOURCE) as GeoJSONSource | undefined)?.setData(cycloneFeatures(tracks));
    this._clear();
    for (const track of tracks) placedPositions(track).forEach((p, i) => this._addMarker(track, p, i === 0));
    this._declutter();
  }

  /** The areas at a point on the screen, the most serious first. */
  areasAt(point: { x: number; y: number }): { level: AreaLevel; track: string }[] {
    const levels: AreaLevel[] = ['warning', 'watch', 'likely_track'];
    const found = this._map.queryRenderedFeatures([point.x, point.y], {
      layers: levels.map((level) => `${SOURCE}-${level}`).filter((id) => this._map.getLayer(id)),
    });
    const seen = new Set<string>();
    return levels.flatMap((level) =>
      found
        .filter((f) => f.properties.kind === level)
        .map((f) => ({ level, track: String(f.properties.track) }))
        .filter((a) => !seen.has(`${a.level} ${a.track}`) && seen.add(`${a.level} ${a.track}`)),
    );
  }

  private _clear(): void {
    for (const { marker } of this._markers) marker.remove();
    this._markers = [];
  }

  private _addMarker(track: CycloneTrack, position: PlacedPosition, latest: boolean): void {
    const el = document.createElement('div');
    const mark = categoryMark(position.category);
    el.className = 'mm-cyclone';
    el.classList.toggle('low', !/\d/.test(mark));
    el.classList.toggle('latest', latest);
    const dot = document.createElement('span');
    dot.className = 'mm-cyclone-dot';
    dot.textContent = mark;
    const label = document.createElement('span');
    label.className = 'mm-label';
    label.textContent = this._opts.label(position);
    el.append(dot, label);
    el.tabIndex = 0;
    el.setAttribute('role', 'button');
    el.setAttribute(
      'aria-label',
      `${track.name ?? 'Tropical system'}, ${label.textContent}: ${categoryText(position.category)}`,
    );
    el.addEventListener('click', (ev) => {
      // Keep the tap from also reaching the chart underneath.
      ev.stopPropagation();
      this._opts.onSelect(track, position);
    });
    el.addEventListener('keydown', (ev) => {
      if (ev.key !== 'Enter' && ev.key !== ' ') return;
      ev.preventDefault();
      ev.stopPropagation();
      this._opts.onSelect(track, position);
    });
    const marker = new Marker({ element: el, anchor: 'center' })
      .setLngLat([position.lon, position.lat])
      .addTo(this._map);
    this._markers.push({ marker, el, position });
  }

  /** Zoomed out, positions crowd together: hide those, and labels, that would overlap. */
  private _declutter(): void {
    const points = this._markers.map(({ position }) => this._map.project([position.lon, position.lat]));
    const markers = spacedOut(points, MARKER_GAP);
    const labels = spacedOut(points, LABEL_GAP);
    this._markers.forEach(({ el }, i) => {
      el.classList.toggle('crowded', !markers[i]);
      el.classList.toggle('unlabelled', !labels[i]);
    });
  }
}

/** Colours for the key in a popup or menu. */
export function areaKey(level: AreaLevel): { name: string; color: string } {
  return { name: AREA_NAMES[level], color: AREA_COLORS[level] };
}
