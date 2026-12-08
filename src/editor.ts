import { LitElement, css, html, nothing, type TemplateResult } from 'lit';
import { followOptions, followValue } from './follow';
import { BASE_PRESETS, CHART_PRESETS, DEFAULT_CHART_LAYERS } from './layers';
import type { EntityConfig, HomeAssistant, LayerConfig, LayerSpec, MarineMapCardConfig } from './types';

type Schema = Record<string, unknown>;

const DEFAULTS: Record<string, unknown> = {
  orientation: 'north',
  follow_resume: 0,
  hours_to_show: 12,
  default_zoom: 13,
  height: 420,
};

const LABELS: Record<string, string> = {
  title: 'Title',
  base_layer: 'Base map',
  charts: 'Charts shown at start',
  chart_options: 'Chart display',
  scheme: 'Colours',
  detail: 'Detail',
  safety_depth: 'Safety depth (m)',
  orientation: 'Orientation',
  follow: 'Follow',
  follow_resume: 'Resume following after a pan (s, 0 = never)',
  hours_to_show: 'Track history (hours)',
  default_zoom: 'Starting zoom',
  height: 'Height (px)',
  entity: 'Entity',
  name: 'Name',
  color: 'Colour (e.g. #e53935)',
  icon: 'Marker',
  track: 'Show track',
  label: 'Show name label',
  heading_entity: 'Heading sensor',
  course_entity: 'Course over ground sensor',
  speed_entity: 'Speed sensor',
  latitude_entity: 'Latitude sensor',
  longitude_entity: 'Longitude sensor',
};

const options = (entries: [string, string][]) => entries.map(([value, label]) => ({ value, label }));
const presetOptions = (presets: Record<string, LayerConfig>) =>
  options(Object.entries(presets).map(([key, p]) => [key, p.name ?? key]));

function isPlainPreset(spec: LayerSpec): string | undefined {
  if (typeof spec === 'string') return CHART_PRESETS[spec] ? spec : undefined;
  const keys = Object.keys(spec).filter((k) => k !== 'preset' && k !== 'visible');
  return spec.preset && CHART_PRESETS[spec.preset] && keys.length === 0 ? spec.preset : undefined;
}

function strip<T extends Record<string, unknown>>(obj: T): T {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== null && v !== '') out[k] = v;
  }
  return out as T;
}

export class MarineMapCardEditor extends LitElement {
  static properties = {
    hass: { attribute: false },
    _config: { state: true },
  };

  static styles = css`
    h3 {
      margin: 20px 0 8px;
      font-size: 14px;
      font-weight: 500;
      color: var(--secondary-text-color);
    }
    .row {
      display: flex;
      align-items: flex-start;
      gap: 4px;
      margin-bottom: 8px;
    }
    .row ha-form {
      flex: 1;
      min-width: 0;
    }
    .add {
      display: flex;
      align-items: center;
      gap: 12px;
      margin-top: 12px;
    }
    .add ha-form {
      flex: 1;
      min-width: 0;
    }
    p {
      margin: 8px 0 0;
      font-size: 12px;
      color: var(--secondary-text-color);
    }
  `;

  declare hass?: HomeAssistant;
  declare _config?: MarineMapCardConfig;

  setConfig(config: MarineMapCardConfig): void {
    this._config = config;
  }

  private get _entities(): (string | EntityConfig)[] {
    return this._config?.entities ?? [];
  }

  private _emit(config: MarineMapCardConfig): void {
    this._config = config;
    this.dispatchEvent(new CustomEvent('config-changed', { detail: { config }, bubbles: true, composed: true }));
  }

  private _label = (schema: { name: string }): string => LABELS[schema.name] ?? schema.name;

  // ------------------------------------------------------------------ general

  private _followOptions(): { value: string; label: string }[] {
    const list = followOptions(this._entities, this.hass?.states ?? {});
    const current = followValue(this._config?.follow, this._entities);
    // A target set in YAML that the menu would not offer is still shown as chosen.
    if (current && !list.some((o) => o.value === current)) list.unshift({ value: current, label: current, listed: true });
    return [{ value: 'none', label: 'Nothing' }, ...list.map(({ value, label }) => ({ value, label }))];
  }

  private _generalSchema(): Schema[] {
    return [
      { name: 'title', selector: { text: {} } },
      { name: 'base_layer', selector: { select: { mode: 'dropdown', options: presetOptions(BASE_PRESETS) } } },
      { name: 'charts', selector: { select: { multiple: true, options: presetOptions(CHART_PRESETS) } } },
      {
        name: 'chart_options',
        type: 'expandable',
        title: LABELS.chart_options,
        schema: [
          {
            name: 'scheme',
            selector: {
              select: {
                mode: 'dropdown',
                options: options([
                  ['day', 'Day'],
                  ['dusk', 'Dusk'],
                  ['night', 'Night'],
                  ['auto', 'Follow dark mode'],
                ]),
              },
            },
          },
          {
            name: 'detail',
            selector: {
              select: {
                mode: 'dropdown',
                options: options([
                  ['base', 'Base'],
                  ['standard', 'Standard'],
                  ['all', 'All'],
                ]),
              },
            },
          },
          { name: 'safety_depth', selector: { number: { min: 0, max: 100, mode: 'box' } } },
        ],
      },
      {
        type: 'grid',
        name: '',
        schema: [
          {
            name: 'follow',
            selector: { select: { mode: 'dropdown', options: this._followOptions() } },
          },
          {
            name: 'orientation',
            selector: {
              select: {
                mode: 'dropdown',
                options: options([
                  ['north', 'North up'],
                  ['heading', 'Heading up'],
                ]),
              },
            },
          },
          { name: 'hours_to_show', selector: { number: { min: 0, max: 168, mode: 'box' } } },
          { name: 'default_zoom', selector: { number: { min: 2, max: 19, mode: 'box' } } },
          { name: 'height', selector: { number: { min: 150, max: 2000, mode: 'box' } } },
          { name: 'follow_resume', selector: { number: { min: 0, max: 3600, mode: 'box' } } },
        ],
      },
    ];
  }

  private _generalData(): Record<string, unknown> {
    const cfg = this._config!;
    const charts = (cfg.chart_layers ?? DEFAULT_CHART_LAYERS)
      .filter((s) => typeof s === 'string' || s.visible !== false)
      .map(isPlainPreset)
      .filter((p): p is string => !!p);
    return {
      title: cfg.title,
      base_layer: typeof cfg.base_layer === 'string' ? cfg.base_layer : cfg.base_layer ? undefined : 'ocean',
      charts,
      chart_options: { scheme: 'day', detail: 'all', safety_depth: 10, ...cfg.chart_options },
      follow: followValue(cfg.follow, this._entities) ?? 'none',
      orientation: cfg.orientation ?? DEFAULTS.orientation,
      hours_to_show: cfg.hours_to_show ?? DEFAULTS.hours_to_show,
      default_zoom: cfg.default_zoom ?? DEFAULTS.default_zoom,
      height: typeof cfg.height === 'number' ? cfg.height : cfg.height ? undefined : DEFAULTS.height,
      follow_resume: cfg.follow_resume ?? DEFAULTS.follow_resume,
    };
  }

  private _generalChanged(ev: CustomEvent): void {
    ev.stopPropagation();
    const cfg = this._config!;
    const value = { ...(ev.detail.value as Record<string, unknown>) };
    const next: Record<string, unknown> = { ...cfg };

    for (const key of ['title', 'orientation', 'hours_to_show', 'default_zoom', 'follow_resume']) {
      next[key] = value[key];
    }
    // A custom (object) base map or CSS height set in YAML is left alone unless a preset/number is chosen.
    if (value.base_layer !== undefined) next.base_layer = value.base_layer;
    if (value.height !== undefined) next.height = value.height;
    const follow = value.follow === 'none' ? undefined : (value.follow as string | undefined);
    next.follow = follow;
    // Following a tracker that is not on the card yet adds it, since the card only follows what it shows.
    const unlisted = followOptions(this._entities, this.hass?.states ?? {}).some((o) => o.value === follow && !o.listed);
    if (follow && unlisted) next.entities = [...this._entities, follow];

    const selected = (value.charts as string[] | undefined) ?? [];
    const current = cfg.chart_layers ?? DEFAULT_CHART_LAYERS;
    const custom = current.filter((s) => !isPlainPreset(s));
    // Charts already in the layer menu stay there (switched off) when unticked.
    const inMenu = current.map(isPlainPreset);
    const chartLayers: LayerSpec[] = [
      ...Object.keys(CHART_PRESETS)
        .filter((p) => selected.includes(p) || inMenu.includes(p))
        .map((p): LayerSpec => (selected.includes(p) ? p : { preset: p, visible: false })),
      ...custom,
    ];
    next.chart_layers =
      JSON.stringify(chartLayers) === JSON.stringify(DEFAULT_CHART_LAYERS) ? undefined : chartLayers;

    const chartOptions = strip({ ...(value.chart_options as Record<string, unknown>) });
    if (chartOptions.scheme === 'day') delete chartOptions.scheme;
    if (chartOptions.detail === 'all') delete chartOptions.detail;
    if (chartOptions.safety_depth === 10) delete chartOptions.safety_depth;
    next.chart_options = Object.keys(chartOptions).length ? chartOptions : undefined;

    if (next.base_layer === 'ocean') delete next.base_layer;
    for (const [key, def] of Object.entries(DEFAULTS)) if (next[key] === def) delete next[key];
    this._emit(strip(next) as unknown as MarineMapCardConfig);
  }

  // ----------------------------------------------------------------- entities

  private _entitySchema(data: EntityConfig, index: number): Schema[] {
    const wildcard = !!data.entity?.includes('*');
    const sensor = { entity: { domain: 'sensor' } };
    return [
      {
        type: 'expandable',
        name: '',
        flatten: true,
        title: data.name || data.entity || data.latitude_entity || `Entity ${index + 1}`,
        schema: [
          { name: 'entity', selector: wildcard ? { text: {} } : { entity: {} } },
          { name: 'name', selector: { text: {} } },
          {
            type: 'grid',
            name: '',
            schema: [
              { name: 'color', selector: { text: {} } },
              {
                name: 'icon',
                selector: {
                  select: {
                    mode: 'dropdown',
                    options: options([
                      ['auto', 'Automatic'],
                      ['vessel', 'Vessel'],
                      ['dot', 'Dot'],
                    ]),
                  },
                },
              },
              { name: 'track', selector: { boolean: {} } },
              { name: 'label', selector: { boolean: {} } },
            ],
          },
          ...(wildcard
            ? []
            : [
                { name: 'heading_entity', selector: sensor },
                { name: 'course_entity', selector: sensor },
                { name: 'speed_entity', selector: sensor },
                { name: 'latitude_entity', selector: sensor },
                { name: 'longitude_entity', selector: sensor },
              ]),
        ],
      },
    ];
  }

  private _entityChanged(index: number, ev: CustomEvent): void {
    ev.stopPropagation();
    const value = strip({ ...(ev.detail.value as EntityConfig) }) as EntityConfig;
    const wildcard = !!value.entity?.includes('*');
    if (value.icon === 'auto') delete value.icon;
    if (value.track === !wildcard) delete value.track;
    if (value.label === !wildcard) delete value.label;

    const entities = [...this._entities];
    if (!value.entity && !value.latitude_entity) {
      entities.splice(index, 1);
    } else {
      entities[index] = Object.keys(value).length === 1 && value.entity && !wildcard ? value.entity : value;
    }
    this._emit({ ...this._config!, entities });
  }

  private _remove(index: number): void {
    const entities = [...this._entities];
    entities.splice(index, 1);
    this._emit({ ...this._config!, entities });
  }

  private _add(ev: CustomEvent): void {
    ev.stopPropagation();
    const entity = (ev.detail.value as { entity?: string }).entity;
    if (entity) this._emit({ ...this._config!, entities: [...this._entities, entity] });
  }

  private _addPattern(): void {
    const pattern: EntityConfig = { entity: 'device_tracker.mmsi_*', name: 'AIS targets' };
    this._emit({ ...this._config!, entities: [...this._entities, pattern] });
  }

  protected render(): TemplateResult | typeof nothing {
    if (!this._config || !this.hass) return nothing;
    return html`
      <ha-form
        .hass=${this.hass}
        .data=${this._generalData()}
        .schema=${this._generalSchema()}
        .computeLabel=${this._label}
        @value-changed=${this._generalChanged}
      ></ha-form>

      <h3>Vessels and devices</h3>
      ${this._entities.map((entry, index) => {
        const data: EntityConfig = typeof entry === 'string' ? { entity: entry } : entry;
        const wildcard = !!data.entity?.includes('*');
        const formData = { icon: 'auto', track: !wildcard, label: !wildcard, ...data };
        return html`
          <div class="row">
            <ha-form
              .hass=${this.hass}
              .data=${formData}
              .schema=${this._entitySchema(data, index)}
              .computeLabel=${this._label}
              @value-changed=${(ev: CustomEvent) => this._entityChanged(index, ev)}
            ></ha-form>
            <ha-icon-button .label=${'Remove'} @click=${() => this._remove(index)}>
              <ha-icon icon="mdi:delete"></ha-icon>
            </ha-icon-button>
          </div>
        `;
      })}
      <div class="add">
        <ha-form
          .hass=${this.hass}
          .data=${{}}
          .schema=${[{ name: 'entity', selector: { entity: {} } }]}
          .computeLabel=${() => 'Add a vessel or device'}
          @value-changed=${this._add}
        ></ha-form>
        <ha-button @click=${this._addPattern}>Add AIS pattern</ha-button>
      </div>
      <p>
        A pattern such as <code>device_tracker.mmsi_*</code> adds every matching entity. Custom chart layers and
        per-entity extras are set in YAML.
      </p>
    `;
  }
}

if (!customElements.get('marine-map-card-editor')) {
  customElements.define('marine-map-card-editor', MarineMapCardEditor);
}
