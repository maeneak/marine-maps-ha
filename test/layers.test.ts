import { describe, expect, it } from 'vitest';
import { CHART_PRESETS, DEFAULT_BASE_LAYERS, DEFAULT_CHART_LAYERS, encDisplayParams, exportUrl, resolveLayer, tileUrls } from '../src/layers';

describe('resolveLayer', () => {
  it('resolves every built-in default', () => {
    for (const spec of [...DEFAULT_BASE_LAYERS, ...DEFAULT_CHART_LAYERS]) {
      const cfg = resolveLayer(spec);
      expect(cfg.url).toMatch(/^https:\/\//);
      expect(cfg.name).toBeTruthy();
    }
  });

  it('lets a preset be overridden', () => {
    const cfg = resolveLayer({ preset: 'gbr_zoning', opacity: 0.6, visible: false });
    expect(cfg.opacity).toBe(0.6);
    expect(cfg.visible).toBe(false);
    expect(cfg.layers).toBe(CHART_PRESETS.gbr_zoning.layers);
  });

  it('accepts a bare tile URL and rejects unknown names', () => {
    expect(resolveLayer('https://example.org/{z}/{x}/{y}.png').url).toBe('https://example.org/{z}/{x}/{y}.png');
    expect(() => resolveLayer('aho_enk')).toThrow(/Unknown map layer "aho_enk"/);
    expect(() => resolveLayer({ name: 'No URL' })).toThrow(/needs a "url"/);
  });
});

describe('tileUrls', () => {
  it('expands subdomains', () => {
    expect(tileUrls(resolveLayer('dark'))).toHaveLength(4);
    expect(tileUrls(resolveLayer('osm'))).toEqual(['https://tile.openstreetmap.org/{z}/{x}/{y}.png']);
  });

  it('builds a WMS tile template with the bbox token left for MapLibre', () => {
    const [url] = tileUrls(resolveLayer('gbr_zoning'));
    expect(url).toContain('REQUEST=GetMap');
    expect(url).toContain('CRS=EPSG%3A3857');
    expect(url).toContain('LAYERS=ea%3AGBR_GBRMPA_Zoning-2003');
    expect(url.endsWith('&BBOX={bbox-epsg-3857}')).toBe(true);
  });
});

describe('chart export requests', () => {
  const req = { bbox: [16221000.4, -1915000.2, 16241000, -1895000], width: 1024, height: 1024, ratio: 2 };

  it('asks an ENC service for a transparent image with display settings', () => {
    const url = new URL(exportUrl(resolveLayer('aho_enc'), req, encDisplayParams({ scheme: 'night' }, false)));
    expect(url.pathname.endsWith('/MaritimeChartService/MapServer/export')).toBe(true);
    expect(url.searchParams.get('bbox')).toBe('16221000,-1915000,16241000,-1895000');
    expect(url.searchParams.get('size')).toBe('1024,1024');
    expect(url.searchParams.get('dpi')).toBe('192');
    expect(url.searchParams.get('transparent')).toBe('true');
    const params = JSON.parse(url.searchParams.get('display_params')!).ECDISParameters.DynamicParameters.Parameter;
    expect(params).toContainEqual({ name: 'ColorScheme', value: 4 });
  });

  it('does not send ENC options to a plain image service', () => {
    const url = new URL(exportUrl(resolveLayer('aho_paper'), req, 'unused'));
    expect(url.pathname.endsWith('/exportImage')).toBe(true);
    expect(url.searchParams.has('display_params')).toBe(false);
  });

  it('follows dark mode when the scheme is auto', () => {
    const scheme = (dark: boolean) =>
      JSON.parse(encDisplayParams({ scheme: 'auto' }, dark)).ECDISParameters.DynamicParameters.Parameter[0].value;
    expect(scheme(false)).toBe(0);
    expect(scheme(true)).toBe(4);
  });
});
