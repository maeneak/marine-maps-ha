import type { ChartOptions, LayerConfig, LayerSpec } from './types';

const ESRI = 'https://server.arcgisonline.com/ArcGIS/rest/services';
const AHO = 'https://services.hydro.gov.au/site1/rest/services';
const AHO_CREDIT = 'Australian Hydrographic Office © Commonwealth of Australia – NOT FOR NAVIGATION';

/** Built-in base maps. Each fills the whole map. */
export const BASE_PRESETS: Record<string, LayerConfig> = {
  ocean: {
    name: 'Ocean',
    url: `${ESRI}/Ocean/World_Ocean_Base/MapServer/tile/{z}/{y}/{x}`,
    max_native_zoom: 13,
    attribution: 'Esri, GEBCO, NOAA, Garmin',
  },
  satellite: {
    name: 'Satellite',
    url: `${ESRI}/World_Imagery/MapServer/tile/{z}/{y}/{x}`,
    max_native_zoom: 18,
    attribution: 'Esri, Maxar, Earthstar Geographics',
  },
  osm: {
    name: 'Street map',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    max_native_zoom: 19,
    attribution: '© OpenStreetMap contributors',
  },
  dark: {
    name: 'Dark',
    url: 'https://{s}.basemaps.cartocdn.com/dark_all/{z}/{x}/{y}.png',
    subdomains: 'abcd',
    max_native_zoom: 20,
    attribution: '© OpenStreetMap contributors © CARTO',
  },
  gebco: {
    name: 'Bathymetry (GEBCO)',
    type: 'wms',
    url: 'https://wms.gebco.net/mapserv',
    layers: 'GEBCO_LATEST',
    transparent: false,
    tile_size: 512,
    attribution: 'GEBCO',
  },
};

/** Built-in chart overlays, drawn over the base map in the order listed. */
export const CHART_PRESETS: Record<string, LayerConfig> = {
  aho_enc: {
    name: 'AHO charts (ENC)',
    type: 'enc',
    url: `${AHO}/MCS/AHOENCOnline/MapServer/exts/MaritimeChartService/MapServer/export`,
    min_zoom: 4,
    attribution: AHO_CREDIT,
  },
  aho_paper: {
    name: 'AHO paper charts',
    type: 'arcgis',
    url: `${AHO}/Basemaps/AHOChartSeries/ImageServer/exportImage`,
    min_zoom: 4,
    attribution: AHO_CREDIT,
  },
  aho_simple: {
    name: 'AHO charts (simplified)',
    type: 'arcgis',
    url: `${AHO}/Basemaps/AHOENCSimplifiedSeries/ImageServer/exportImage`,
    min_zoom: 4,
    attribution: AHO_CREDIT,
  },
  noaa_enc: {
    name: 'NOAA charts (USA)',
    type: 'enc',
    url: 'https://gis.charttools.noaa.gov/arcgis/rest/services/MCS/ENCOnline/MapServer/exts/MaritimeChartService/MapServer/export',
    min_zoom: 4,
    attribution: 'NOAA Office of Coast Survey – NOT FOR NAVIGATION',
  },
  gbr_zoning: {
    name: 'Marine park zoning (GBRMPA)',
    type: 'wms',
    url: 'https://maps.eatlas.org.au/maps/wms',
    layers: 'ea:GBR_GBRMPA_Zoning-2003',
    opacity: 0.35,
    info_properties: ['TYPE', 'ALT_ZONE', 'NAME', 'PERMIT_DES'],
    attribution: 'Zoning © GBRMPA / eAtlas',
  },
  openseamap: {
    name: 'OpenSeaMap seamarks',
    url: 'https://tiles.openseamap.org/seamark/{z}/{x}/{y}.png',
    max_native_zoom: 18,
    attribution: '© OpenSeaMap contributors',
  },
};

export const DEFAULT_BASE_LAYERS: LayerSpec[] = ['ocean', 'satellite', 'osm', 'dark'];
export const DEFAULT_CHART_LAYERS: LayerSpec[] = [
  'aho_enc',
  { preset: 'aho_paper', visible: false },
  { preset: 'gbr_zoning', visible: false },
  { preset: 'openseamap', visible: false },
];

/** Turn a preset name, a URL, or a layer object into a complete layer definition. */
export function resolveLayer(spec: LayerSpec): LayerConfig {
  const all: Record<string, LayerConfig> = { ...BASE_PRESETS, ...CHART_PRESETS };
  if (typeof spec === 'string') {
    if (all[spec]) return { ...all[spec], preset: spec };
    if (/^https?:\/\//.test(spec)) return { url: spec, name: 'Custom' };
    throw new Error(`Unknown map layer "${spec}"`);
  }
  if (!spec || typeof spec !== 'object') throw new Error('Invalid map layer');
  if (spec.preset) {
    const preset = all[spec.preset];
    if (!preset) throw new Error(`Unknown map layer "${spec.preset}"`);
    return { ...preset, ...spec };
  }
  if (!spec.url) throw new Error('A custom map layer needs a "url" (or a "preset")');
  return { name: 'Custom', ...spec };
}

/** True for layers drawn as one image per view rather than as tiles. */
export function isImageLayer(cfg: LayerConfig): boolean {
  return cfg.type === 'enc' || cfg.type === 'arcgis';
}

function withQuery(url: string, query: URLSearchParams | string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${query}`;
}

/** Tile URL templates for an xyz or tiled-WMS layer, in the form MapLibre expects. */
export function tileUrls(cfg: LayerConfig): string[] {
  let template = cfg.url!;
  if (cfg.type === 'wms') {
    const size = String(cfg.tile_size ?? 256);
    const q = new URLSearchParams({
      SERVICE: 'WMS',
      VERSION: '1.3.0',
      REQUEST: 'GetMap',
      LAYERS: cfg.layers ?? '',
      STYLES: '',
      CRS: 'EPSG:3857',
      WIDTH: size,
      HEIGHT: size,
      FORMAT: cfg.format ?? 'image/png',
      TRANSPARENT: String(cfg.transparent ?? true),
    });
    // Appended unencoded: MapLibre substitutes this token per tile.
    template = `${withQuery(cfg.url!, q)}&BBOX={bbox-epsg-3857}`;
  }
  if (!template.includes('{s}')) return [template];
  return [...(cfg.subdomains ?? 'abc')].map((s) => template.replace('{s}', s));
}

const SCHEMES: Record<string, number> = { day: 0, dusk: 2, night: 4 };
const DETAIL: Record<string, string> = { base: '1', standard: '1,2', all: '1,2,4' };

/** S-52 display settings understood by Esri Maritime Chart Service endpoints (AHO, NOAA). */
export function encDisplayParams(options: ChartOptions, darkMode: boolean): string {
  const scheme = options.scheme === 'auto' ? (darkMode ? 'night' : 'day') : (options.scheme ?? 'day');
  const depth = options.safety_depth ?? 10;
  const params: [string, number | string][] = [
    ['ColorScheme', SCHEMES[scheme] ?? 0],
    ['DisplayCategory', DETAIL[options.detail ?? 'all'] ?? DETAIL.all],
    ['SafetyContour', depth],
    ['SafetyDepth', depth],
    ['ShallowContour', Math.min(5, depth)],
    ['DeepContour', Math.max(10, depth)],
  ];
  return JSON.stringify({
    ECDISParameters: {
      version: '11.5',
      DynamicParameters: { Parameter: params.map(([name, value]) => ({ name, value })) },
    },
  });
}

export interface ExportRequest {
  /** [minx, miny, maxx, maxy] in Web Mercator metres. */
  bbox: number[];
  /** Image size in device pixels. */
  width: number;
  height: number;
  /** Device pixels per CSS pixel used for this request. */
  ratio: number;
}

/** URL of a whole-view chart image from an ArcGIS export / exportImage endpoint. */
export function exportUrl(cfg: LayerConfig, req: ExportRequest, displayParams: string): string {
  const enc = cfg.type === 'enc';
  const q = new URLSearchParams({
    bbox: req.bbox.map((v) => Math.round(v)).join(','),
    bboxSR: '3857',
    imageSR: '3857',
    size: `${req.width},${req.height}`,
    format: enc ? 'png32' : 'png',
    f: 'image',
  });
  if (enc) {
    q.set('transparent', 'true');
    q.set('dpi', String(Math.round(96 * req.ratio)));
    q.set('display_params', displayParams);
  }
  return withQuery(cfg.url!, q);
}

/**
 * Ask a WMS layer what is at a point (GetFeatureInfo). `x`/`y` are Web Mercator
 * metres and `resolution` is metres per pixel at the current zoom. Returns one
 * list of text lines per feature, in the order of the layer's `info_properties`.
 */
export async function fetchFeatureInfo(
  cfg: LayerConfig,
  x: number,
  y: number,
  resolution: number,
  signal?: AbortSignal,
): Promise<string[][]> {
  // A small north-up window centred on the point, so map rotation does not matter.
  const half = 50;
  const props = cfg.info_properties ?? [];
  const q = new URLSearchParams({
    service: 'WMS',
    version: '1.1.1',
    request: 'GetFeatureInfo',
    layers: cfg.layers ?? '',
    query_layers: cfg.layers ?? '',
    styles: '',
    srs: 'EPSG:3857',
    bbox: [x - half * resolution, y - half * resolution, x + half * resolution, y + half * resolution].join(','),
    width: String(half * 2 + 1),
    height: String(half * 2 + 1),
    x: String(half),
    y: String(half),
    info_format: 'application/json',
    feature_count: '3',
  });
  if (props.length) q.set('propertyName', props.join(','));
  const res = await fetch(withQuery(cfg.url!, q), { signal });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const json = (await res.json()) as { features?: { properties?: Record<string, unknown> }[] };
  return (json.features ?? []).map((f) => {
    const p = f.properties ?? {};
    const keys = props.length ? props : Object.keys(p).slice(0, 6);
    return keys
      .map((k) => p[k])
      .filter((v) => v !== null && v !== undefined && v !== '')
      .map(String);
  });
}
