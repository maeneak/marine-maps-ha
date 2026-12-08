import type { ImageSource, Map as MlMap, RasterSourceSpecification } from 'maplibre-gl';
import { MERCATOR_MAX, fromMercator, mercatorResolution, toMercator } from './geo';
import { exportUrl, tileUrls } from './layers';
import type { LayerConfig } from './types';

/**
 * Zoom levels in the card's configuration follow the usual web-map convention
 * (256 px tiles, as used by OpenStreetMap and Leaflet). MapLibre counts from a
 * 512 px world, so its zoom is one less.
 */
export const ZOOM_OFFSET = 1;

export interface ChartLayerOptions {
  visible: boolean;
  /** Id of the style layer this one must sit beneath, if that layer exists yet. */
  before: () => string | undefined;
  /** Current S-52 display parameter string; read on every chart request. */
  displayParams: () => string;
}

export interface ChartLayer {
  readonly id: string;
  readonly cfg: LayerConfig;
  visible: boolean;
  add(): void;
  remove(): void;
  setVisible(visible: boolean): void;
  redraw(): void;
}

function layerZoomRange(cfg: LayerConfig): { minzoom: number; maxzoom: number } {
  return {
    minzoom: Math.max(0, (cfg.min_zoom ?? 0) - ZOOM_OFFSET),
    // MapLibre's layer maxzoom is exclusive.
    maxzoom: cfg.max_zoom !== undefined ? Math.min(24, cfg.max_zoom - ZOOM_OFFSET + 1) : 24,
  };
}

/** An xyz or tiled-WMS layer. */
export class TileChart implements ChartLayer {
  visible: boolean;

  constructor(
    private readonly map: MlMap,
    readonly id: string,
    readonly cfg: LayerConfig,
    private readonly opts: ChartLayerOptions,
  ) {
    this.visible = opts.visible;
  }

  add(): void {
    const cfg = this.cfg;
    const source: RasterSourceSpecification = {
      type: 'raster',
      tiles: tileUrls(cfg),
      tileSize: cfg.tile_size ?? 256,
      maxzoom: cfg.max_native_zoom ?? 22,
      scheme: cfg.tms ? 'tms' : 'xyz',
    };
    this.map.addSource(this.id, source);
    this.map.addLayer(
      {
        id: this.id,
        type: 'raster',
        source: this.id,
        ...layerZoomRange(cfg),
        layout: { visibility: this.visible ? 'visible' : 'none' },
        paint: { 'raster-opacity': cfg.opacity ?? 1 },
      },
      this.opts.before(),
    );
  }

  remove(): void {
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
    if (this.map.getSource(this.id)) this.map.removeSource(this.id);
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (this.map.getLayer(this.id)) {
      this.map.setLayoutProperty(this.id, 'visibility', visible ? 'visible' : 'none');
    }
  }

  redraw(): void {
    // Tile URLs do not depend on display options.
  }
}

const MAX_IMAGE_PX = 4096;
/** Extra margin requested around the view, as a fraction of its longer side. */
const PAD = 0.25;
/** Zoom change that makes the current image too coarse or too fine to keep. */
const ZOOM_TOLERANCE = 0.2;

/**
 * A chart drawn as one image covering the view, fetched from an ArcGIS
 * "export" endpoint, instead of a grid of tiles. Chart servers place labels
 * and symbols per request, so tiling cuts them off at every tile edge.
 *
 * The image is requested with a margin, and a new one is only fetched when the
 * view leaves that margin or the zoom changes, so following a moving vessel
 * does not hit the chart server on every position update.
 */
export class ImageChart implements ChartLayer {
  visible: boolean;
  private _covered?: { zoom: number; bbox: number[] };
  private _timer?: number;
  private _retryTimer?: number;
  private readonly _onMoveEnd = () => {
    window.clearTimeout(this._timer);
    this._timer = window.setTimeout(() => this._refresh(false), 150);
  };
  private readonly _onError = (ev: unknown) => {
    // The chart server did not answer. Forget what was requested so the next
    // map move asks again, and try once more shortly in case the view is still.
    const sourceId = (ev as { sourceId?: string }).sourceId;
    if (sourceId !== undefined && sourceId !== this.id) return;
    if (!this._covered) return;
    this._covered = undefined;
    window.clearTimeout(this._retryTimer);
    this._retryTimer = window.setTimeout(() => this._refresh(false), 15_000);
  };

  constructor(
    private readonly map: MlMap,
    readonly id: string,
    readonly cfg: LayerConfig,
    private readonly opts: ChartLayerOptions,
  ) {
    this.visible = opts.visible;
  }

  add(): void {
    this.map.on('moveend', this._onMoveEnd);
    this.map.on('error', this._onError);
    this._refresh(true);
  }

  remove(): void {
    this.map.off('moveend', this._onMoveEnd);
    this.map.off('error', this._onError);
    window.clearTimeout(this._timer);
    window.clearTimeout(this._retryTimer);
    if (this.map.getLayer(this.id)) this.map.removeLayer(this.id);
    if (this.map.getSource(this.id)) this.map.removeSource(this.id);
    this._covered = undefined;
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    if (visible) this._refresh(false);
    else this._show(false);
  }

  redraw(): void {
    this._refresh(true);
  }

  private _show(show: boolean): void {
    if (this.map.getLayer(this.id)) {
      this.map.setLayoutProperty(this.id, 'visibility', show ? 'visible' : 'none');
    }
  }

  private _refresh(force: boolean): void {
    const map = this.map;
    if (!this.visible) return;
    const zoom = map.getZoom();
    const range = layerZoomRange(this.cfg);
    if (zoom < range.minzoom || zoom >= range.maxzoom) {
      this._show(false);
      return;
    }
    this._show(true);

    const canvas = map.getCanvas();
    if (!canvas.clientWidth || !canvas.clientHeight) return;

    // getBounds() is the north-up box around the view, so it also covers a rotated map.
    const b = map.getBounds();
    const [west, south] = toMercator(b.getWest(), b.getSouth());
    const [east, north] = toMercator(b.getEast(), b.getNorth());
    if (
      !force &&
      this._covered &&
      Math.abs(this._covered.zoom - zoom) < ZOOM_TOLERANCE &&
      west >= this._covered.bbox[0] &&
      south >= this._covered.bbox[1] &&
      east <= this._covered.bbox[2] &&
      north <= this._covered.bbox[3]
    ) {
      return;
    }

    const pad = Math.max(east - west, north - south) * PAD;
    const bbox = [
      west - pad,
      Math.max(-MERCATOR_MAX, south - pad),
      east + pad,
      Math.min(MERCATOR_MAX, north + pad),
    ];
    const resolution = mercatorResolution(zoom);
    const width = (bbox[2] - bbox[0]) / resolution;
    const height = (bbox[3] - bbox[1]) / resolution;
    if (width < 1 || height < 1) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2, MAX_IMAGE_PX / width, MAX_IMAGE_PX / height);

    const url = exportUrl(
      this.cfg,
      { bbox, width: Math.round(width * ratio), height: Math.round(height * ratio), ratio },
      this.opts.displayParams(),
    );
    const nw = fromMercator(bbox[0], bbox[3]);
    const se = fromMercator(bbox[2], bbox[1]);
    const coordinates: [[number, number], [number, number], [number, number], [number, number]] = [
      [nw[0], nw[1]],
      [se[0], nw[1]],
      [se[0], se[1]],
      [nw[0], se[1]],
    ];
    this._covered = { zoom, bbox };

    const source = map.getSource(this.id) as ImageSource | undefined;
    if (source) {
      // The previous image stays on screen until the new one has loaded.
      source.updateImage({ url, coordinates });
      return;
    }
    map.addSource(this.id, { type: 'image', url, coordinates });
    map.addLayer(
      {
        id: this.id,
        type: 'raster',
        source: this.id,
        paint: { 'raster-opacity': this.cfg.opacity ?? 1, 'raster-fade-duration': 0 },
      },
      this.opts.before(),
    );
  }
}
