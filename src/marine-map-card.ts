import { LitElement, html, nothing, unsafeCSS, type PropertyValues, type TemplateResult } from 'lit';
import { unsafeSVG } from 'lit/directives/unsafe-svg.js';
import {
  Map as MlMap,
  Marker,
  Popup,
  ScaleControl,
  setWorkerUrl,
  type GeoJSONSource,
  type MapMouseEvent,
} from 'maplibre-gl';
import maplibreCss from 'maplibre-gl/dist/maplibre-gl.css?inline';
import workerSource from 'maplibre-gl/dist/maplibre-gl-worker.mjs?raw';
import {
  angleDiff,
  bearingDeg,
  distanceM,
  formatBearing,
  formatDistance,
  formatPosition,
  globToRegExp,
  mercatorResolution,
  toKnots,
  toMercator,
  toNumber,
  validHeading,
  validPosition,
  type LatLon,
} from './geo';
import { CycloneFeed } from './cyclone-feed';
import { CYCLONES_BOTTOM, CycloneLayer, areaKey } from './cyclone-layer';
import {
  categoryText,
  currentTracks,
  formatWhen,
  nextExpiry,
  nextIssueShort,
  placedPositions,
  trackBounds,
  undrawnText,
  type CycloneTrack,
  type PlacedPosition,
} from './cyclones';
import { stubEntity } from './follow';
import {
  capTrack,
  fetchHistory,
  pointsFromAttributes,
  pointsFromPair,
  pruneTrack,
  thinTrack,
  type HistoryResult,
  type TrackPoint,
} from './history';
import {
  ICON_CLOSE,
  ICON_COMPASS,
  ICON_FIT,
  ICON_FOLLOW,
  ICON_INFO,
  ICON_LAYERS,
  ICON_MINUS,
  ICON_PLUS,
} from './icons';
import {
  DEFAULT_BASE_LAYERS,
  DEFAULT_CHART_LAYERS,
  encDisplayParams,
  fetchFeatureInfo,
  isImageLayer,
  resolveLayer,
} from './layers';
import { ImageChart, TileChart, ZOOM_OFFSET, type ChartLayer, type ChartLayerOptions } from './map-layers';
import { DEFAULT_HEIGHT, MIN_ROWS, cssHeight, fillsCell, gridRows, heightPx, type Rows } from './size';
import { cardStyles } from './styles';
import type { EntityConfig, HassEntity, HomeAssistant, LayerConfig, MarineMapCardConfig } from './types';
import './editor';

const COLORS = ['#e53935', '#1e88e5', '#43a047', '#fb8c00', '#8e24aa', '#00acc1', '#6d4c41', '#3949ab'];
const WILDCARD_COLOR = '#455a64';
const SAFE_COLOR = /^[#\w(),.\s%-]+$/;
const HEADING_ATTRS = ['true_heading', 'heading'];
const COURSE_ATTRS = ['course', 'cog', 'course_over_ground'];
const SPEED_ATTRS = ['speed', 'sog', 'speed_over_ground'];
const INFO_ATTRS = ['mmsi', 'callsign', 'ship_type', 'nav_status', 'destination'];
/** Below this speed a course over ground is noise, so it is not used to point the icon. */
const MIN_COURSE_SPEED_KN = 0.5;
/** Movement needed before a course is derived from the track. */
const MIN_COURSE_DISTANCE_M = 10;
/** Heading change needed before a heading-up chart turns, so compass jitter does not shake it. */
const ROTATE_DEADBAND_DEG = 1.5;
const DEFAULT_HOURS = 12;
const DEFAULT_ZOOM = 13;
const MAX_ZOOM = 19;
// Only used when Home Assistant has no home location: the middle of Australia, whose charts are the default.
const FALLBACK_CENTER: [number, number] = [-25, 134];
const TRACKS = 'mm-tracks';
const TRACKS_CASING = 'mm-tracks-casing';
const BOM_CREDIT = 'Cyclone tracks © Bureau of Meteorology';
/** Longest wait a browser timer can hold. */
const MAX_TIMEOUT = 2 ** 31 - 1;

interface Spec {
  index: number;
  cfg: EntityConfig;
  key: string;
  wildcard: boolean;
  include?: RegExp;
  exclude: RegExp[];
}

interface Item {
  key: string;
  spec: Spec;
  cfg: EntityConfig;
  color: string;
  size: number;
  watch: string[];
  refs: (HassEntity | undefined)[];
  name: string;
  pos?: LatLon;
  posTime?: number;
  /** Direction the icon points, degrees true. */
  heading?: number;
  hdg?: number;
  cog?: number;
  speedKn?: number;
  derivedCourse?: number;
  marker?: Marker;
  el?: HTMLDivElement;
  shape?: string;
  track: TrackPoint[];
  pairTimer?: number;
}

function toSpec(entry: string | EntityConfig, index: number): Spec {
  if (!entry || (typeof entry !== 'string' && typeof entry !== 'object')) {
    throw new Error(`Entity ${index + 1} is not valid`);
  }
  const cfg: EntityConfig = typeof entry === 'string' ? { entity: entry } : { ...entry };
  const pair = !!(cfg.latitude_entity || cfg.longitude_entity);
  if (pair && !(cfg.latitude_entity && cfg.longitude_entity)) {
    throw new Error(`Entity ${index + 1}: set both latitude_entity and longitude_entity`);
  }
  if (!cfg.entity && !pair) {
    throw new Error(`Entity ${index + 1}: set "entity", or "latitude_entity" and "longitude_entity"`);
  }
  const wildcard = !!cfg.entity?.includes('*');
  if (wildcard && pair) throw new Error(`Entity ${index + 1}: a wildcard cannot be combined with position sensors`);
  return {
    index,
    cfg,
    key: cfg.entity ?? `${cfg.latitude_entity}|${cfg.longitude_entity}`,
    wildcard,
    include: wildcard ? globToRegExp(cfg.entity!) : undefined,
    exclude: ([] as string[]).concat(cfg.exclude ?? []).map(globToRegExp),
  };
}

function safeColor(color: string | undefined, fallback: string): string {
  return color && SAFE_COLOR.test(color) ? color : fallback;
}

function prettyKey(key: string): string {
  if (key === 'mmsi') return 'MMSI';
  const text = key.replace(/_/g, ' ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function shapeSvg(shape: string, color: string): string {
  const body =
    shape === 'vessel'
      ? `<path d="M12 1.5c3.2 3.9 5 8 5 12.6V21a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 21v-6.9c0-4.6 1.8-8.7 5-12.6z" fill="${color}" stroke="#fff" stroke-width="1.5" stroke-linejoin="round"/>`
      : `<circle cx="12" cy="12" r="7" fill="${color}" stroke="#fff" stroke-width="2"/>`;
  return `<svg viewBox="0 0 24 24">${body}</svg>`;
}

// MapLibre runs part of its work in a web worker loaded from a separate file.
// The worker source is embedded here so the card stays a single file to deploy.
let workerConfigured = false;
function configureWorker(): void {
  if (workerConfigured) return;
  workerConfigured = true;
  setWorkerUrl(URL.createObjectURL(new Blob([workerSource], { type: 'text/javascript' })));
}

export class MarineMapCard extends LitElement {
  static properties = {
    layout: { type: String, reflect: true },
    _config: { state: true },
    _selected: { state: true },
    _follow: { state: true },
    _headingUp: { state: true },
    _busy: { state: true },
    _layersOpen: { state: true },
    _layerState: { state: true },
    _error: { state: true },
    _cyclone: { state: true },
  };

  static styles = [unsafeCSS(maplibreCss), cardStyles];

  declare layout?: string;
  declare _config?: MarineMapCardConfig;
  declare _selected: string | null;
  declare _follow: string | null;
  declare _headingUp: boolean;
  declare _busy: boolean;
  declare _layersOpen: boolean;
  /** Bumped whenever a layer is switched, to re-render the layer menu and attribution. */
  declare _layerState: number;
  declare _error?: string;
  /** The system, and which of its positions, that the panel describes. */
  declare _cyclone: { id: string; t?: string } | null;

  private _hass?: HomeAssistant;
  private _configJson = '';
  private _specs: Spec[] = [];
  private _items = new Map<string, Item>();
  private _itemsDirty = true;
  private _lastResolve = 0;
  private _generation = 0;

  private _map?: MlMap;
  private _ready = false;
  private _scale?: ScaleControl;
  private _bases: ChartLayer[] = [];
  private _overlays: ChartLayer[] = [];
  private _tracksOn = true;
  private _hiddenGroups = new Set<number>();
  private _tracksDirty = false;
  private _darkMode = false;
  private _viewReady = false;
  private _historyQueue = new Set<string>();
  private _historyTimer?: number;
  private _resumeTimer?: number;
  private _popup?: Popup;
  private _infoAbort?: AbortController;
  private readonly _cycloneFeed = new CycloneFeed(() => this._cyclonesChanged());
  private _cycloneLayer?: CycloneLayer;
  private _cyclonesOn = true;
  private _expiryTimer?: number;

  constructor() {
    super();
    this._selected = null;
    this._follow = null;
    this._headingUp = false;
    this._busy = false;
    this._layersOpen = false;
    this._layerState = 0;
    this._cyclone = null;
  }

  static getConfigElement(): HTMLElement {
    return document.createElement('marine-map-card-editor');
  }

  static getStubConfig(hass?: HomeAssistant): Partial<MarineMapCardConfig> {
    const first = stubEntity(hass?.states ?? {});
    return { entities: first ? [first] : [], follow: !!first };
  }

  set hass(hass: HomeAssistant | undefined) {
    this._hass = hass;
    const dark = !!hass?.themes?.darkMode;
    if (dark !== this._darkMode) {
      this._darkMode = dark;
      if (this._config?.chart_options?.scheme === 'auto') this._overlays.forEach((o) => o.redraw());
    }
    this._sync();
  }

  get hass(): HomeAssistant | undefined {
    return this._hass;
  }

  setConfig(config: MarineMapCardConfig): void {
    if (!config || typeof config !== 'object') throw new Error('Invalid configuration');
    const entities = config.entities ?? [];
    if (!Array.isArray(entities)) throw new Error('"entities" must be a list');
    const specs = entities.map(toSpec);
    // Resolve every layer now so a typo shows as a card error instead of a blank map.
    if (config.base_layer !== undefined) resolveLayer(config.base_layer);
    (config.base_layers ?? []).forEach(resolveLayer);
    (config.chart_layers ?? []).forEach(resolveLayer);

    const json = JSON.stringify(config);
    if (json === this._configJson) return;
    this._configJson = json;
    this._config = config;
    this._specs = specs;
    this._follow = this._defaultFollow();
    this._selected = this._follow;
    this._headingUp = config.orientation === 'heading';
    this._tracksOn = true;
    this._cyclonesOn = true;
    this._hiddenGroups.clear();
    if (this._ready) this._rebuild();
  }

  /** Height in masonry views, in units of 50 px. */
  getCardSize(): number {
    return Math.ceil((heightPx(this._config?.height) ?? DEFAULT_HEIGHT) / 50) + (this._config?.title ? 1 : 0);
  }

  /** Size in a sections dashboard: the full section width, and rows from the height option. */
  getGridOptions(): { columns: 'full'; rows: Rows; min_columns: number; min_rows: number } {
    return {
      columns: 'full',
      rows: gridRows(this._config?.height, !!this._config?.title),
      min_columns: 6,
      min_rows: MIN_ROWS,
    };
  }

  /** The map fills a cell its container sizes, or else takes its own height. */
  private _fills(): boolean {
    const rows = this._config?.grid_options?.rows ?? this.getGridOptions().rows;
    return fillsCell(this.layout, rows);
  }

  connectedCallback(): void {
    super.connectedCallback();
    // Re-attached after being removed (e.g. dashboard edit mode): build the map again.
    if (this.hasUpdated && !this._map && this._config) {
      this._error = undefined;
      this._initMap();
    }
  }

  disconnectedCallback(): void {
    super.disconnectedCallback();
    // A WebGL context is a limited resource; release it while the card is off screen.
    this._destroyMap();
  }

  // ---------------------------------------------------------------- rendering

  protected render(): TemplateResult | typeof nothing {
    const cfg = this._config;
    if (!cfg) return nothing;
    const fill = this._fills();
    return html`
      <ha-card .header=${cfg.title}>
        <div class=${fill ? 'wrap fill' : 'wrap'} style=${fill ? '' : `--mm-height:${cssHeight(cfg.height)}`}>
          <div id="map"></div>
          ${this._error ? html`<div class="error">${this._error}</div>` : nothing}
          <div class="tools left">
            <div class="group">
              ${this._button('Zoom in', ICON_PLUS, () => this._map?.zoomIn())}
              ${this._button('Zoom out', ICON_MINUS, () => this._map?.zoomOut())}
            </div>
            <div class="group">
              <button
                class=${this._headingUp ? 'active' : ''}
                title=${this._headingUp ? 'Heading up – tap for north up' : 'North up – tap for heading up'}
                aria-pressed=${this._headingUp}
                @click=${() => this._toggleOrientation()}
              >
                <span class="needle">${this._icon(ICON_COMPASS)}</span>
              </button>
              ${this._button(this._follow ? 'Stop following' : 'Follow vessel', ICON_FOLLOW, () => this._toggleFollow(), !!this._follow)}
              ${this._button('Show all vessels', ICON_FIT, () => this._fitAll())}
            </div>
          </div>
          ${cfg.show_layer_control === false
            ? nothing
            : html`<div class="tools right">
                <div class="group">
                  ${this._button('Layers', ICON_LAYERS, () => (this._layersOpen = !this._layersOpen), this._layersOpen)}
                </div>
              </div>`}
          ${this._renderCyclones()}
          ${this._layersOpen ? this._renderLayers() : nothing}
          ${this._busy ? html`<div class="loading">Loading chart…</div>` : nothing}
          <div class="attrib" title=${this._attribution()}>${this._attribution()}</div>
          ${this._renderCycloneInfo() ?? this._renderInfo()}
        </div>
      </ha-card>
    `;
  }

  private _button(title: string, icon: string, onClick: () => void, active = false): TemplateResult {
    return html`<button class=${active ? 'active' : ''} title=${title} aria-label=${title} @click=${onClick}>
      ${this._icon(icon)}
    </button>`;
  }

  private _icon(markup: string): TemplateResult {
    return html`<svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
    >
      ${unsafeSVG(markup)}
    </svg>`;
  }

  private _attribution(): string {
    void this._layerState;
    const texts = [...this._bases, ...this._overlays]
      .filter((l) => l.visible && l.cfg.attribution)
      .map((l) => l.cfg.attribution!);
    if (this._cyclonesOn && this._currentCyclones().length) texts.push(BOM_CREDIT);
    return [...new Set(texts)].join(' · ');
  }

  private _renderLayers(): TemplateResult {
    void this._layerState;
    const groups = this._specs.filter((s) => s.wildcard);
    return html`
      <div class="layers">
        <h3>Base map</h3>
        ${this._bases.map(
          (l) => html`<label>
            <input type="radio" name="base" .checked=${l.visible} @change=${() => this._setBase(l)} />
            ${l.cfg.name}
          </label>`,
        )}
        ${this._overlays.length ? html`<h3>Charts</h3>` : nothing}
        ${this._overlays.map(
          (l) => html`<label>
            <input
              type="checkbox"
              .checked=${l.visible}
              @change=${(ev: Event) => this._setOverlay(l, (ev.target as HTMLInputElement).checked)}
            />
            ${l.cfg.name}
          </label>`,
        )}
        <h3>Show</h3>
        <label>
          <input
            type="checkbox"
            .checked=${this._tracksOn}
            @change=${(ev: Event) => this._setTracks((ev.target as HTMLInputElement).checked)}
          />
          Tracks
        </label>
        ${this._cycloneFeed.state.data?.followed
          ? html`<label>
              <input
                type="checkbox"
                .checked=${this._cyclonesOn}
                @change=${(ev: Event) => this._setCyclones((ev.target as HTMLInputElement).checked)}
              />
              Tropical cyclones${this._cycloneFeed.state.data.complete && !this._currentCyclones().length
                ? ' (none now)'
                : ''}
            </label>`
          : nothing}
        ${groups.map(
          (s) => html`<label>
            <input
              type="checkbox"
              .checked=${!this._hiddenGroups.has(s.index)}
              @change=${(ev: Event) => this._setGroup(s, (ev.target as HTMLInputElement).checked)}
            />
            ${s.cfg.name ?? 'AIS targets'}
          </label>`,
        )}
      </div>
    `;
  }

  private _renderInfo(): TemplateResult | typeof nothing {
    if (this._config?.show_info === false || !this._selected) return nothing;
    const item = this._items.get(this._selected);
    if (!item) return nothing;

    const fields: [string, string][] = [];
    if (item.pos) fields.push(['Position', formatPosition(item.pos)]);
    if (item.speedKn !== undefined) fields.push(['SOG', `${item.speedKn.toFixed(1)} kn`]);
    if (item.hdg !== undefined) fields.push(['HDG', formatBearing(item.hdg)]);
    if (item.cog !== undefined) fields.push(['COG', formatBearing(item.cog)]);
    const ref = this._referenceItem();
    if (ref && ref !== item && ref.pos && item.pos) {
      fields.push([
        `From ${ref.name}`,
        `${formatDistance(distanceM(ref.pos, item.pos))} · ${formatBearing(bearingDeg(ref.pos, item.pos))}`,
      ]);
    }
    const attrs = item.cfg.entity ? this._hass?.states[item.cfg.entity]?.attributes : undefined;
    if (attrs) {
      for (const key of item.cfg.attributes ?? INFO_ATTRS) {
        const v = attrs[key];
        if (v !== undefined && v !== null && v !== '') fields.push([prettyKey(key), String(v)]);
      }
      if (!item.cfg.attributes && toNumber(attrs.length) !== undefined && toNumber(attrs.beam) !== undefined) {
        fields.push(['Size', `${attrs.length} × ${attrs.beam} m`]);
      }
    }
    if (item.posTime) fields.push(['Updated', this._formatTime(item.posTime)]);

    const following = this._follow === item.key;
    return html`
      <div class="info">
        <div class="info-head">
          <span class="swatch" style="background:${item.color}"></span>
          <span class="info-name">${item.name}</span>
          ${this._button(following ? 'Stop following' : 'Follow', ICON_FOLLOW, () => this._setFollow(following ? null : item.key), following)}
          ${item.cfg.entity ? this._button('Details', ICON_INFO, () => this._moreInfo(item.cfg.entity!)) : nothing}
          ${this._button('Close', ICON_CLOSE, () => (this._selected = null))}
        </div>
        <div class="info-grid">
          ${item.pos
            ? fields.map(
                ([k, v]) => html`<div class="field"><span class="k">${k}</span><span class="v">${v}</span></div>`,
              )
            : html`<div class="field"><span class="v">No position</span></div>`}
        </div>
      </div>
    `;
  }

  /** A time of day in the user's Home Assistant language and 12/24-hour setting. */
  private _formatTime(time: number): string {
    const locale = this._hass?.locale;
    const format = locale?.time_format;
    const hour12 = format === '12' ? true : format === '24' ? false : undefined;
    const language = format === 'system' ? undefined : locale?.language;
    try {
      return new Date(time).toLocaleTimeString(language, { hour12 });
    } catch {
      return new Date(time).toLocaleTimeString();
    }
  }

  protected updated(changed: PropertyValues): void {
    if (!this._map && !this._error && this._config && this.isConnected) this._initMap();
    const wrap = this.renderRoot.querySelector<HTMLElement>('.wrap');
    const info = this.renderRoot.querySelector<HTMLElement>('.info');
    // Lift the scale bar and attribution clear of the info panel.
    wrap?.style.setProperty('--mm-bottom', info ? `${info.offsetHeight + 12}px` : '0px');
    if (changed.has('_selected')) {
      for (const key of [changed.get('_selected') as string | null | undefined, this._selected]) {
        const item = key ? this._items.get(key) : undefined;
        if (item) this._renderMarker(item);
      }
    }
  }

  // ---------------------------------------------------------------- map setup

  private _initMap(): void {
    const el = this.renderRoot.querySelector<HTMLElement>('#map');
    const cfg = this._config;
    if (!el || !cfg || this._map) return;
    configureWorker();

    const home = this._hass?.config;
    const center: [number, number] =
      cfg.center ?? (home?.latitude !== undefined ? [home.latitude, home.longitude ?? 0] : FALLBACK_CENTER);
    let map: MlMap;
    try {
      map = new MlMap({
        container: el,
        style: {
          version: 8,
          sources: {},
          layers: [{ id: 'mm-background', type: 'background', paint: { 'background-color': '#cfe3ee' } }],
        },
        center: [center[1], center[0]],
        zoom: (cfg.default_zoom ?? DEFAULT_ZOOM) - ZOOM_OFFSET,
        minZoom: 1,
        maxZoom: MAX_ZOOM - ZOOM_OFFSET,
        attributionControl: false,
        // The chart stays flat, and only turns in heading-up mode.
        maxPitch: 0,
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
      });
    } catch (err) {
      console.error('marine-map-card: could not create the map', err);
      this._error = 'The map could not start. This browser may not support WebGL.';
      return;
    }
    this._map = map;
    map.touchZoomRotate.disableRotation();
    map.keyboard.disableRotation();

    map.on('load', () => {
      if (this._map !== map) return;
      this._ready = true;
      this._rebuild();
    });
    map.on('dragstart', (ev) => {
      if ((ev as { originalEvent?: unknown }).originalEvent) this._pauseFollow();
    });
    map.on('click', (ev) => this._onMapClick(ev));
    map.on('rotate', () => this._onRotate());
    map.on('resize', () => {
      if (!this._viewReady) this._initView();
    });
    map.on('dataloading', () => (this._busy = true));
    map.on('idle', () => (this._busy = false));
    const warned = new Set<string>();
    map.on('error', (ev) => {
      // One line per source is enough; a chart server that is down fails every request.
      const id = (ev as { sourceId?: string }).sourceId ?? 'map';
      if (warned.has(id)) return;
      warned.add(id);
      console.warn(`marine-map-card: ${id}:`, ev.error?.message ?? ev.error);
    });
  }

  private _destroyMap(): void {
    this._generation++;
    window.clearTimeout(this._resumeTimer);
    window.clearTimeout(this._historyTimer);
    this._historyTimer = undefined;
    window.clearTimeout(this._expiryTimer);
    this._cycloneFeed.stop();
    this._cycloneLayer = undefined;
    this._infoAbort?.abort();
    for (const item of this._items.values()) this._destroyItem(item);
    this._items.clear();
    this._historyQueue.clear();
    this._itemsDirty = true;
    this._bases = [];
    this._overlays = [];
    this._popup = undefined;
    this._scale = undefined;
    this._map?.remove();
    this._map = undefined;
    this._ready = false;
    this._viewReady = false;
    this._busy = false;
  }

  /** Tear down and recreate everything derived from the configuration. */
  private _rebuild(): void {
    const map = this._map;
    const cfg = this._config;
    if (!map || !cfg || !this._ready) return;
    this._generation++;

    for (const item of this._items.values()) this._destroyItem(item);
    this._items.clear();
    this._historyQueue.clear();
    this._itemsDirty = true;
    this._popup?.remove();

    this._cycloneLayer?.remove();
    this._cycloneLayer = undefined;
    for (const layer of [...this._bases, ...this._overlays]) layer.remove();
    for (const id of [TRACKS, TRACKS_CASING]) if (map.getLayer(id)) map.removeLayer(id);
    if (map.getSource(TRACKS)) map.removeSource(TRACKS);
    if (this._scale) map.removeControl(this._scale);
    this._scale = undefined;

    // Tracks sit above every chart layer.
    map.addSource(TRACKS, { type: 'geojson', data: { type: 'FeatureCollection', features: [] } });
    const width = cfg.track_width ?? 3;
    const visibility = this._tracksOn ? 'visible' : 'none';
    map.addLayer({
      id: TRACKS_CASING,
      type: 'line',
      source: TRACKS,
      layout: { 'line-join': 'round', 'line-cap': 'round', visibility },
      paint: { 'line-color': '#ffffff', 'line-width': width + 2, 'line-opacity': 0.55 },
    });
    map.addLayer({
      id: TRACKS,
      type: 'line',
      source: TRACKS,
      layout: { 'line-join': 'round', 'line-cap': 'round', visibility },
      paint: { 'line-color': ['get', 'color'], 'line-width': width, 'line-opacity': 0.9 },
    });

    // Cyclones sit between the charts and the vessels' tracks.
    if (cfg.cyclones === false) {
      this._cycloneFeed.stop();
    } else {
      this._cycloneLayer = new CycloneLayer(map, {
        before: TRACKS_CASING,
        label: (p) => formatWhen(p.t, this._hass, { weekday: 'short', hour: 'numeric', minute: '2-digit' }),
        onSelect: (track, position) => this._showCyclone(track, position),
      });
      this._cycloneLayer.add();
      this._cyclonesChanged();
    }
    const chartsBelow = this._cycloneLayer ? CYCLONES_BOTTOM : TRACKS_CASING;

    // Base maps: one visible at a time.
    const baseCfgs = (cfg.base_layers ?? DEFAULT_BASE_LAYERS).map(resolveLayer);
    let initial: LayerConfig | undefined = baseCfgs[0];
    if (cfg.base_layer !== undefined) {
      const wanted = resolveLayer(cfg.base_layer);
      initial = baseCfgs.find((b) => b.name === wanted.name);
      if (!initial) {
        initial = wanted;
        baseCfgs.unshift(wanted);
      }
    }
    const overlayCfgs = (cfg.chart_layers ?? DEFAULT_CHART_LAYERS).map(resolveLayer);

    // Style layers are created lazily, so each one finds the next existing
    // layer above it to keep the configured stacking order.
    const order: ChartLayer[] = [];
    const make = (c: LayerConfig, id: string, visible: boolean): ChartLayer => {
      const opts: ChartLayerOptions = {
        visible,
        before: () => {
          const next = order.slice(order.findIndex((l) => l.id === id) + 1).find((l) => map.getLayer(l.id));
          return next?.id ?? chartsBelow;
        },
        displayParams: () => encDisplayParams(cfg.chart_options ?? {}, this._darkMode),
      };
      const layer = isImageLayer(c) ? new ImageChart(map, id, c, opts) : new TileChart(map, id, c, opts);
      order.push(layer);
      return layer;
    };
    this._bases = baseCfgs.map((c, i) => make(c, `mm-base-${i}`, c === initial));
    this._overlays = overlayCfgs.map((c, i) => make(c, `mm-chart-${i}`, c.visible !== false));
    for (const layer of order) layer.add();

    if (cfg.show_scale !== false) {
      this._scale = new ScaleControl({ unit: 'nautical', maxWidth: 110 });
      map.addControl(this._scale, 'bottom-left');
    }

    this._layerState++;
    this._sync(true);
  }

  private _setBase(layer: ChartLayer): void {
    for (const b of this._bases) b.setVisible(b === layer);
    this._layerState++;
  }

  private _setOverlay(layer: ChartLayer, visible: boolean): void {
    layer.setVisible(visible);
    this._layerState++;
  }

  private _setTracks(visible: boolean): void {
    this._tracksOn = visible;
    for (const id of [TRACKS, TRACKS_CASING]) {
      if (this._map?.getLayer(id)) this._map.setLayoutProperty(id, 'visibility', visible ? 'visible' : 'none');
    }
    this._layerState++;
  }

  private _setGroup(spec: Spec, visible: boolean): void {
    if (visible) this._hiddenGroups.delete(spec.index);
    else this._hiddenGroups.add(spec.index);
    for (const item of this._items.values()) if (item.spec === spec) this._renderMarker(item);
    this._layerState++;
  }

  // ----------------------------------------------------------------- entities

  private _resolveItems(): void {
    const hass = this._hass!;
    this._itemsDirty = false;
    this._lastResolve = Date.now();

    const wanted = new Map<string, { spec: Spec; cfg: EntityConfig }>();
    for (const spec of this._specs) {
      if (!spec.wildcard && !wanted.has(spec.key)) wanted.set(spec.key, { spec, cfg: spec.cfg });
    }
    const wild = this._specs.filter((s) => s.wildcard);
    if (wild.length) {
      for (const id of Object.keys(hass.states)) {
        if (wanted.has(id)) continue;
        const spec = wild.find((s) => s.include!.test(id) && !s.exclude.some((x) => x.test(id)));
        // The spec's name labels the group, so each target keeps its own friendly name.
        if (spec) wanted.set(id, { spec, cfg: { ...spec.cfg, entity: id, name: undefined, exclude: undefined } });
      }
    }

    for (const [key, item] of this._items) {
      if (wanted.has(key)) continue;
      this._destroyItem(item);
      this._items.delete(key);
      if (item.track.length) this._tracksDirty = true;
      if (this._selected === key) this._selected = null;
    }

    for (const [key, { spec, cfg }] of wanted) {
      if (this._items.has(key)) continue;
      const item: Item = {
        key,
        spec,
        cfg,
        color: safeColor(cfg.color, spec.wildcard ? WILDCARD_COLOR : COLORS[spec.index % COLORS.length]),
        size: Math.min(64, Math.max(10, cfg.size ?? (spec.wildcard ? 20 : 28))),
        watch: [
          cfg.entity,
          cfg.latitude_entity,
          cfg.longitude_entity,
          cfg.heading_entity,
          cfg.course_entity,
          cfg.speed_entity,
        ].filter((id): id is string => !!id),
        refs: [],
        name: key,
        track: [],
      };
      this._items.set(key, item);
      if (this._tracked(item)) this._queueHistory(item);
    }
  }

  private _tracked(item: Item): boolean {
    return item.cfg.track ?? !item.spec.wildcard;
  }

  private _destroyItem(item: Item): void {
    window.clearTimeout(item.pairTimer);
    item.pairTimer = undefined;
    item.marker?.remove();
    item.marker = undefined;
    item.el = undefined;
  }

  private _sync(force = false): void {
    const hass = this._hass;
    if (!hass || !this._map || !this._ready || !this._config) return;
    if (this._cycloneLayer) this._cycloneFeed.start(hass);
    const hasWildcards = this._specs.some((s) => s.wildcard);
    if (this._itemsDirty || (hasWildcards && Date.now() - this._lastResolve > 5000)) this._resolveItems();

    let panelStale = false;
    for (const item of this._items.values()) {
      let dirty = force;
      for (let i = 0; i < item.watch.length; i++) {
        const state = hass.states[item.watch[i]];
        if (state !== item.refs[i]) {
          item.refs[i] = state;
          dirty = true;
        }
      }
      if (dirty) {
        this._updateItem(item, false);
        if (item.key === this._selected || item.key === this._follow) panelStale = true;
      }
    }
    if (!this._viewReady) this._initView();
    this._afterUpdate();
    if (panelStale) this.requestUpdate();
  }

  /** Apply the camera and track changes gathered while entities were updated. */
  private _afterUpdate(): void {
    this._updateCamera();
    if (this._tracksDirty) this._flushTracks();
  }

  private _updateItem(item: Item, fromTimer: boolean): void {
    const hass = this._hass;
    if (!hass) return;
    const cfg = item.cfg;
    const state = cfg.entity ? hass.states[cfg.entity] : undefined;
    const attrs = state?.attributes ?? {};
    item.name = cfg.name ?? attrs.friendly_name ?? cfg.entity ?? item.key;

    // Speed, normalised to knots.
    if (cfg.speed_entity) {
      const s = hass.states[cfg.speed_entity];
      item.speedKn = toKnots(toNumber(s?.state), s?.attributes.unit_of_measurement ?? cfg.speed_unit);
    } else {
      const keys = cfg.speed_attribute ? [cfg.speed_attribute] : SPEED_ATTRS;
      const raw = keys.map((k) => toNumber(attrs[k])).find((v) => v !== undefined);
      item.speedKn = toKnots(raw, cfg.speed_unit);
    }

    // Heading and course.
    const firstHeading = (keys: string[]) => keys.map((k) => validHeading(attrs[k])).find((v) => v !== undefined);
    if (cfg.heading_entity) item.hdg = validHeading(hass.states[cfg.heading_entity]?.state);
    else item.hdg = firstHeading(cfg.heading_attribute ? [cfg.heading_attribute] : HEADING_ATTRS);
    const course = cfg.course_entity
      ? validHeading(hass.states[cfg.course_entity]?.state)
      : firstHeading(COURSE_ATTRS);

    // Position.
    let pos: LatLon | undefined;
    let time: number | undefined;
    if (cfg.latitude_entity && cfg.longitude_entity) {
      const la = hass.states[cfg.latitude_entity];
      const lo = hass.states[cfg.longitude_entity];
      pos = validPosition(la?.state, lo?.state);
      if (la && lo) time = Math.max(Date.parse(la.last_updated), Date.parse(lo.last_updated));
      const changed = pos && item.pos && (pos.lat !== item.pos.lat || pos.lon !== item.pos.lon);
      if (changed && !fromTimer) {
        // The two sensors update a moment apart. Wait for both before moving,
        // otherwise the track picks up a kink on every fix.
        if (!item.pairTimer) {
          item.pairTimer = window.setTimeout(() => {
            item.pairTimer = undefined;
            this._updateItem(item, true);
            this._afterUpdate();
            if (item.key === this._selected) this.requestUpdate();
          }, 400);
        }
        pos = item.pos;
        time = item.posTime;
      }
    } else if (state) {
      pos = validPosition(attrs.latitude, attrs.longitude);
      time = Date.parse(state.last_updated);
    }

    const moved = !!pos && (!item.pos || pos.lat !== item.pos.lat || pos.lon !== item.pos.lon);
    item.pos = pos;
    item.posTime = pos ? time : undefined;
    if (moved && pos && this._tracked(item)) this._appendTrack(item, pos, time || Date.now());

    item.cog = course ?? item.derivedCourse;
    const courseUsable = item.speedKn === undefined || item.speedKn >= MIN_COURSE_SPEED_KN;
    item.heading = item.hdg ?? (courseUsable ? item.cog : item.heading);

    this._renderMarker(item);
  }

  private _renderMarker(item: Item): void {
    const map = this._map;
    if (!map) return;
    if (!item.pos || this._hiddenGroups.has(item.spec.index)) {
      item.marker?.remove();
      item.marker = undefined;
      item.el = undefined;
      return;
    }
    if (!item.marker || !item.el) {
      const el = document.createElement('div');
      el.className = 'mm-marker';
      el.style.width = el.style.height = `${item.size}px`;
      el.style.setProperty('--mm-color', item.color);
      const rot = document.createElement('div');
      rot.className = 'mm-rot';
      el.append(rot);
      if (item.cfg.label ?? !item.spec.wildcard) {
        const label = document.createElement('span');
        label.className = 'mm-label';
        el.append(label);
      }
      el.tabIndex = 0;
      el.setAttribute('role', 'button');
      el.addEventListener('click', (ev) => {
        // Keep the tap from also reaching the chart underneath.
        ev.stopPropagation();
        this._select(item);
      });
      el.addEventListener('keydown', (ev) => {
        if (ev.key !== 'Enter' && ev.key !== ' ') return;
        ev.preventDefault();
        ev.stopPropagation();
        this._select(item);
      });
      item.el = el;
      item.shape = undefined;
      item.marker = new Marker({ element: el, anchor: 'center' }).setLngLat([item.pos.lon, item.pos.lat]).addTo(map);
    } else {
      item.marker.setLngLat([item.pos.lon, item.pos.lat]);
    }

    const el = item.el;
    const rot = el.firstElementChild as HTMLElement;
    const icon = item.cfg.icon ?? 'auto';
    const shape = icon === 'vessel' || (icon === 'auto' && item.heading !== undefined) ? 'vessel' : 'dot';
    if (shape !== item.shape) {
      item.shape = shape;
      rot.innerHTML = shapeSvg(shape, item.color);
    }
    rot.style.transform = `rotate(${Math.round((item.heading ?? 0) - map.getBearing())}deg)`;
    const selected = this._selected === item.key;
    el.classList.toggle('selected', selected);
    el.style.zIndex = selected ? '3' : item.spec.wildcard ? '1' : '2';
    // textContent, never innerHTML: AIS vessel names come from whoever transmits them.
    const label = el.querySelector<HTMLElement>('.mm-label');
    if (label && label.textContent !== item.name) label.textContent = item.name;
    if (el.getAttribute('aria-label') !== item.name) el.setAttribute('aria-label', item.name);
  }

  private _select(item: Item): void {
    this._cyclone = null;
    this._selected = item.key;
  }

  private _onRotate(): void {
    const map = this._map;
    if (!map) return;
    const bearing = map.getBearing();
    for (const item of this._items.values()) {
      const rot = item.el?.firstElementChild as HTMLElement | undefined;
      if (rot) rot.style.transform = `rotate(${Math.round((item.heading ?? 0) - bearing)}deg)`;
    }
    const needle = this.renderRoot.querySelector<HTMLElement>('.needle');
    if (needle) needle.style.transform = `rotate(${-bearing}deg)`;
  }

  // ------------------------------------------------------------------- tracks

  private _minDistance(): number {
    return Math.max(0, this._config?.track_min_distance ?? 5);
  }

  private _maxPoints(): number {
    return Math.max(100, this._config?.max_track_points ?? 5000);
  }

  private _hours(): number {
    return Math.max(0, this._config?.hours_to_show ?? DEFAULT_HOURS);
  }

  private _appendTrack(item: Item, pos: LatLon, time: number): void {
    const last = item.track[item.track.length - 1];
    if (last) {
      const d = distanceM(last, pos);
      if (d < this._minDistance()) return;
      if (d >= MIN_COURSE_DISTANCE_M) item.derivedCourse = bearingDeg(last, pos);
    }
    item.track.push({ lat: pos.lat, lon: pos.lon, t: time });
    const hours = this._hours();
    if (hours > 0) item.track = pruneTrack(item.track, Date.now() - hours * 3600_000);
    item.track = capTrack(item.track, this._maxPoints());
    this._tracksDirty = true;
  }

  private _flushTracks(): void {
    this._tracksDirty = false;
    const source = this._map?.getSource(TRACKS) as GeoJSONSource | undefined;
    if (!source) return;
    const features = [...this._items.values()]
      .filter((i) => i.track.length >= 2)
      .map((i) => ({
        type: 'Feature' as const,
        properties: { color: safeColor(i.cfg.track_color, i.color) },
        geometry: { type: 'LineString' as const, coordinates: i.track.map((p) => [p.lon, p.lat]) },
      }));
    source.setData({ type: 'FeatureCollection', features });
  }

  private _queueHistory(item: Item): void {
    if (this._hours() <= 0) return;
    this._historyQueue.add(item.key);
    if (!this._historyTimer) this._historyTimer = window.setTimeout(() => void this._loadHistory(), 250);
  }

  private async _loadHistory(): Promise<void> {
    this._historyTimer = undefined;
    const hass = this._hass;
    if (!hass) return;
    const generation = this._generation;
    const items = [...this._historyQueue].map((k) => this._items.get(k)).filter((i): i is Item => !!i);
    this._historyQueue.clear();
    if (!items.length) return;

    const start = new Date(Date.now() - this._hours() * 3600_000);
    const isPair = (i: Item) => !!i.cfg.latitude_entity;
    const attrIds = items.filter((i) => !isPair(i)).map((i) => i.cfg.entity!);
    const pairIds = items.filter(isPair).flatMap((i) => [i.cfg.latitude_entity!, i.cfg.longitude_entity!]);

    let attrRes: HistoryResult = {};
    let pairRes: HistoryResult = {};
    try {
      [attrRes, pairRes] = await Promise.all([
        attrIds.length ? fetchHistory(hass, attrIds, start, true) : {},
        pairIds.length ? fetchHistory(hass, pairIds, start, false) : {},
      ]);
    } catch (err) {
      console.warn('marine-map-card: could not load track history', err);
      return;
    }
    if (generation !== this._generation) return;

    for (const item of items) {
      const raw = isPair(item)
        ? pointsFromPair(pairRes[item.cfg.latitude_entity!], pairRes[item.cfg.longitude_entity!])
        : pointsFromAttributes(attrRes[item.cfg.entity!]);
      if (!raw.length) continue;
      // Keep anything recorded live while the history request was in flight.
      const lastTime = raw[raw.length - 1].t;
      const live = item.track.filter((p) => p.t > lastTime);
      item.track = capTrack(thinTrack(raw.concat(live), this._minDistance()), this._maxPoints());
      this._tracksDirty = true;

      if (item.derivedCourse === undefined && item.track.length >= 2) {
        const [a, b] = item.track.slice(-2);
        if (distanceM(a, b) >= MIN_COURSE_DISTANCE_M) item.derivedCourse = bearingDeg(a, b);
      }
      this._updateItem(item, true);
    }
    this._afterUpdate();
    this.requestUpdate();
  }

  // --------------------------------------------------------- view and follow

  private _explicitItems(): Item[] {
    return [...this._items.values()].filter((i) => !i.spec.wildcard);
  }

  private _defaultFollow(): string | null {
    const follow = this._config?.follow;
    if (!follow) return null;
    const explicit = this._specs.filter((s) => !s.wildcard);
    if (follow === true) return explicit[0]?.key ?? null;
    return explicit.find((s) => s.key === follow || s.cfg.entity === follow)?.key ?? follow;
  }

  /** The vessel that ranges, bearings and heading-up are taken from: the followed one, else the first listed. */
  private _referenceItem(): Item | undefined {
    const key = this._follow ?? this._defaultFollow();
    return (key ? this._items.get(key) : undefined) ?? this._explicitItems().find((i) => i.pos);
  }

  private _initView(): void {
    const map = this._map;
    const cfg = this._config;
    if (!map || !cfg || !this._ready) return;
    const canvas = map.getCanvas();
    if (!canvas.clientWidth || !canvas.clientHeight) return;

    if (cfg.center) {
      this._viewReady = true;
      return;
    }
    const followed = this._follow ? this._items.get(this._follow) : undefined;
    if (followed?.pos) {
      map.jumpTo({
        center: [followed.pos.lon, followed.pos.lat],
        zoom: (cfg.default_zoom ?? DEFAULT_ZOOM) - ZOOM_OFFSET,
      });
      this._viewReady = true;
      return;
    }
    if (this._fitAll(false)) this._viewReady = true;
  }

  /** Keep the followed vessel centred and, in heading-up mode, its heading at the top. */
  private _updateCamera(): void {
    const map = this._map;
    // Leave the camera alone mid-zoom; the next position update catches up.
    if (!map || !this._viewReady || map.isZooming()) return;
    const target: { center?: [number, number]; bearing?: number } = {};

    const followed = this._follow ? this._items.get(this._follow) : undefined;
    if (followed?.pos) {
      const c = map.getCenter();
      if (Math.abs(c.lng - followed.pos.lon) > 1e-7 || Math.abs(c.lat - followed.pos.lat) > 1e-7) {
        target.center = [followed.pos.lon, followed.pos.lat];
      }
    }
    if (this._headingUp) {
      const heading = this._referenceItem()?.heading;
      if (heading !== undefined && Math.abs(angleDiff(heading, map.getBearing())) >= ROTATE_DEADBAND_DEG) {
        target.bearing = heading;
      }
    }
    if (target.center || target.bearing !== undefined) map.easeTo({ ...target, duration: 600 });
  }

  private _toggleOrientation(): void {
    this._headingUp = !this._headingUp;
    if (this._headingUp) this._updateCamera();
    else this._map?.easeTo({ bearing: 0, duration: 600 });
  }

  private _fitAll(animate = true): boolean {
    const map = this._map;
    if (!map) return false;
    let items = this._explicitItems().filter((i) => i.pos);
    if (!items.length) items = [...this._items.values()].filter((i) => i.pos);
    if (!items.length) return false;
    if (animate) this._setFollow(null);
    const lons = items.map((i) => i.pos!.lon);
    const lats = items.map((i) => i.pos!.lat);
    map.fitBounds(
      [
        [Math.min(...lons), Math.min(...lats)],
        [Math.max(...lons), Math.max(...lats)],
      ],
      {
        padding: 60,
        maxZoom: (this._config?.default_zoom ?? DEFAULT_ZOOM) - ZOOM_OFFSET,
        bearing: map.getBearing(),
        animate,
      },
    );
    return true;
  }

  private _toggleFollow(): void {
    if (this._follow) {
      this._setFollow(null);
      return;
    }
    const selected = this._selected ? this._items.get(this._selected) : undefined;
    const target = (selected?.pos ? selected : undefined) ?? this._referenceItem();
    if (target) this._setFollow(target.key);
  }

  private _setFollow(key: string | null): void {
    window.clearTimeout(this._resumeTimer);
    this._follow = key;
    if (!key) return;
    if (this._config?.show_info !== false) this._selected = key;
    this._updateCamera();
  }

  /** The user dragged the chart: stop following, optionally resuming after a while. */
  private _pauseFollow(): void {
    const key = this._follow;
    if (!key) return;
    window.clearTimeout(this._resumeTimer);
    this._follow = null;
    const resume = this._config?.follow_resume ?? 0;
    if (resume > 0) {
      this._resumeTimer = window.setTimeout(() => {
        if (!this._follow) this._setFollow(key);
      }, resume * 1000);
    }
  }

  private _moreInfo(entityId: string): void {
    this.dispatchEvent(
      new CustomEvent('hass-more-info', { detail: { entityId }, bubbles: true, composed: true }),
    );
  }

  // ---------------------------------------------------------------- cyclones

  /** The systems to show: read, and not expired. */
  private _currentCyclones(): CycloneTrack[] {
    return this._cycloneLayer ? currentTracks(this._cycloneFeed.state.data?.tracks ?? [], Date.now()) : [];
  }

  private _setCyclones(visible: boolean): void {
    this._cyclonesOn = visible;
    this._cyclonesChanged();
  }

  /** Draw what the feed has now, and again when a track expires. */
  private _cyclonesChanged(): void {
    const tracks = this._currentCyclones();
    this._cycloneLayer?.show(this._cyclonesOn ? tracks : []);
    window.clearTimeout(this._expiryTimer);
    const expiry = nextExpiry(tracks, Date.now());
    if (expiry !== undefined) {
      this._expiryTimer = window.setTimeout(
        () => this._cyclonesChanged(),
        Math.min(MAX_TIMEOUT, expiry - Date.now() + 1000),
      );
    }
    this._layerState++;
  }

  /** A line over the map for each system, which is often out of view, and for anything not known. */
  private _renderCyclones(): TemplateResult | typeof nothing {
    void this._layerState;
    const { data, unreadable } = this._cycloneFeed.state;
    if (!this._cycloneLayer || !this._cyclonesOn) return nothing;
    if (unreadable) {
      return html`<div class="cyclones">
        <div class="cyclone-note">Cyclone data can’t be read. Update this card.</div>
      </div>`;
    }
    if (!data?.followed) return nothing;
    const tracks = this._currentCyclones();
    if (data.complete && !tracks.length) return nothing;
    return html`
      <div class="cyclones">
        ${tracks.map((track) => {
          const next = nextIssueShort(track.next_issue);
          const undrawn = undrawnText(track);
          return html`<button class="cyclone" title="Show on the map" @click=${() => this._goToCyclone(track)}>
            <b>${track.name ?? 'Tropical system'}</b>
            <span>${track.issued ? `Issued ${this._cycloneTime(track.issued)}` : 'Issue time not known'}</span>
            ${next ? html`<span>Next by ${next}</span>` : nothing}
            ${undrawn ? html`<span class="warn">${undrawn}</span>` : nothing}
          </button>`;
        })}
        ${data.complete
          ? nothing
          : html`<div class="cyclone-note">
              ${tracks.length
                ? 'There may be more cyclone warnings than shown'
                : 'Cyclone warnings couldn’t be checked'}
            </div>`}
      </div>
    `;
  }

  private _cycloneTime(when: string): string {
    return formatWhen(when, this._hass, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
  }

  /** Show a system whole, clear of its details panel. */
  private async _goToCyclone(track: CycloneTrack): Promise<void> {
    this._showCyclone(track, placedPositions(track)[0]);
    await this.updateComplete;
    const map = this._map;
    const bounds = trackBounds(track);
    if (!map || !bounds) return;
    this._setFollow(null);
    const height = map.getCanvas().clientHeight;
    const panel = this.renderRoot.querySelector<HTMLElement>('.info')?.offsetHeight ?? 0;
    map.fitBounds(bounds, {
      padding: { top: 50, left: 50, right: 50, bottom: Math.min(panel + 50, height - 120) },
      bearing: map.getBearing(),
    });
  }

  private _showCyclone(track: CycloneTrack, position?: PlacedPosition): void {
    this._popup?.remove();
    this._cyclone = { id: track.id, t: position?.t };
  }

  /** Everything BOM says about the chosen system, at one of its positions. */
  private _renderCycloneInfo(): TemplateResult | undefined {
    void this._layerState;
    const chosen = this._cyclonesOn ? this._cyclone : null;
    const track = chosen && this._currentCyclones().find((t) => t.id === chosen.id);
    if (!chosen || !track) return undefined;
    const placed = placedPositions(track);
    // A new issue has other times: go back to where BOM last found it.
    const position = placed.find((p) => p.t === chosen.t) ?? placed[0];

    const fields: [string, string][] = [];
    if (position) {
      const here = { lat: position.lat, lon: position.lon };
      const when = formatWhen(position.t, this._hass, {
        weekday: 'short',
        day: 'numeric',
        month: 'short',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      });
      fields.push([position === placed[0] ? 'Found' : 'Forecast for', when]);
      fields.push(['Strength', categoryText(position.category)]);
      fields.push(['Position', formatPosition(here)]);
      if (position.uncertainty_km) fields.push(['Within', formatDistance(position.uncertainty_km * 1000)]);
      const ref = this._referenceItem();
      if (ref?.pos) {
        const range = `${formatDistance(distanceM(ref.pos, here))} · ${formatBearing(bearingDeg(ref.pos, here))}`;
        fields.push([`From ${ref.name}`, range]);
      }
      if (position === placed[0] && track.movement) fields.push(['Moving', track.movement]);
    }
    fields.push(['Issued', track.issued ? this._cycloneTime(track.issued) : 'Not known']);
    const zones = track.areas.filter((a) => a.level !== 'likely_track');
    return html`
      <div class="info cyclone-panel">
        <div class="info-head">
          <span class="info-name">${track.name ?? 'Tropical system'}</span>
          ${this._button('Close', ICON_CLOSE, () => (this._cyclone = null))}
        </div>
        <div class="cyclone-info">
          ${track.headline ? html`<p>${track.headline}</p>` : nothing}
          <div class="info-grid">
            ${fields.map(
              ([k, v]) => html`<div class="field"><span class="k">${k}</span><span class="v">${v}</span></div>`,
            )}
          </div>
          ${zones.map((area) => {
            const { name, color } = areaKey(area.level);
            return html`<p>
              <span class="key" style="background:${color}"></span><b>${name}:</b> ${area.coast ?? 'as drawn on the map'}
              ${area.undrawn ? html`<strong>Not all of it could be drawn.</strong>` : nothing}
            </p>`;
          })}
          ${zones.length
            ? html`<p class="mute">BOM shades the land only. The sea beside a zone isn’t clear of it.</p>`
            : nothing}
          <p>
            ${track.next_issue ? `${track.next_issue.replace(/\.?$/, '.')} ` : ''}<a
              href=${track.url}
              target="_blank"
              rel="noreferrer"
              >Open BOM’s track map</a
            >, which can show positions that aren’t here, such as where it crosses the coast.
          </p>
          <p class="mute">© Commonwealth of Australia, Bureau of Meteorology</p>
        </div>
      </div>
    `;
  }

  // ------------------------------------------------------------ tap on chart

  private _onMapClick(ev: MapMouseEvent): void {
    const map = this._map;
    if (!map) return;
    if (this._layersOpen) {
      this._layersOpen = false;
      return;
    }
    if (this._config?.click_info === false) return;
    this._infoAbort?.abort();
    this._popup?.remove();
    const here = { lat: ev.lngLat.lat, lon: ev.lngLat.lng };

    const box = document.createElement('div');
    const add = (className: string, text: string, parent: HTMLElement = box): HTMLDivElement => {
      const el = document.createElement('div');
      el.className = className;
      el.textContent = text;
      parent.append(el);
      return el;
    };
    add('mm-pop-pos', formatPosition(here));
    const ref = this._referenceItem();
    if (ref?.pos) {
      add(
        'mm-pop-note',
        `${formatDistance(distanceM(ref.pos, here))} · ${formatBearing(bearingDeg(ref.pos, here))} from ${ref.name}`,
      );
    }
    for (const { level, track } of this._cycloneLayer?.areasAt(ev.point) ?? []) {
      const system = this._currentCyclones().find((t) => t.id === track);
      const { name, color } = areaKey(level);
      const section = add('mm-pop-feature', '');
      const title = add('mm-pop-key', name, section);
      title.style.setProperty('--mm-color', color);
      add('', system?.name ?? 'Tropical system', section);
      if (system?.issued) add('mm-pop-note', `Issued ${this._cycloneTime(system.issued)}`, section);
    }
    this._popup = new Popup({ maxWidth: '260px' }).setLngLat(ev.lngLat).setDOMContent(box).addTo(map);

    const queryable = this._overlays.filter((o) => o.visible && o.cfg.type === 'wms' && o.cfg.info_properties);
    if (!queryable.length) return;
    const abort = new AbortController();
    this._infoAbort = abort;
    const [x, y] = toMercator(here.lon, here.lat);
    const resolution = mercatorResolution(map.getZoom());
    for (const o of queryable) {
      const section = add('mm-pop-feature', '');
      add('mm-pop-note', 'Looking up…', section);
      fetchFeatureInfo(o.cfg, x, y, resolution, abort.signal)
        .then((features) => {
          section.replaceChildren();
          if (!features.length) {
            section.remove();
            return;
          }
          features.forEach((lines, i) => {
            const target = i === 0 ? section : add('mm-pop-feature', '');
            for (const line of lines) add('', line, target);
          });
        })
        .catch((err) => {
          if (abort.signal.aborted) return;
          console.warn('marine-map-card: feature lookup failed', err);
          section.replaceChildren();
          add('mm-pop-note', `${o.cfg.name ?? 'Layer'} did not answer`, section);
        });
    }
  }
}

if (!customElements.get('marine-map-card')) customElements.define('marine-map-card', MarineMapCard);

const w = window as unknown as { customCards?: Record<string, unknown>[] };
w.customCards = w.customCards ?? [];
if (!w.customCards.some((c) => c.type === 'marine-map-card')) {
  w.customCards.push({
    type: 'marine-map-card',
    name: 'Marine Map',
    description: 'Marine charts with vessel positions, follow mode, heading-up and tracks.',
    // A live preview would start a WebGL map inside the card picker.
    preview: false,
    documentationURL: 'https://github.com/maeneak/marine-maps-ha',
  });
}
