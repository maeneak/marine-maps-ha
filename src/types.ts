export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, any>;
  last_changed: string;
  last_updated: string;
}

/** The subset of Home Assistant's WebSocket connection this card relies on. */
export interface Connection {
  subscribeMessage<T>(
    callback: (message: T) => void,
    message: { type: string; [key: string]: unknown },
    options?: { resubscribe?: boolean },
  ): Promise<() => Promise<void>>;
  addEventListener(event: 'ready' | 'disconnected', callback: () => void): void;
  removeEventListener(event: 'ready' | 'disconnected', callback: () => void): void;
}

/** The subset of the Home Assistant frontend object this card relies on. */
export interface HomeAssistant {
  states: Record<string, HassEntity>;
  config?: { latitude?: number; longitude?: number; time_zone?: string; components?: string[] };
  connection?: Connection;
  themes?: { darkMode?: boolean };
  /** The user's language, clock and time zone preference. */
  locale?: {
    language?: string;
    time_format?: 'language' | 'system' | '12' | '24';
    time_zone?: 'local' | 'server';
  };
  callWS<T>(msg: Record<string, unknown>): Promise<T>;
}

export interface LayerConfig {
  /** Start from a built-in layer and override some of its options. */
  preset?: string;
  name?: string;
  url?: string;
  /**
   * xyz: tile URL template (default). wms: tiled WMS.
   * arcgis: ArcGIS export/exportImage endpoint, drawn as one image per view.
   * enc: Esri Maritime Chart Service export endpoint (honours chart_options).
   */
  type?: 'xyz' | 'wms' | 'arcgis' | 'enc';
  /** WMS only: properties to show when the map is tapped while this layer is on. */
  info_properties?: string[];
  /** WMS only: comma-separated layer names. */
  layers?: string;
  /** WMS only: image format, default image/png. */
  format?: string;
  /** WMS only: default true. */
  transparent?: boolean;
  attribution?: string;
  opacity?: number;
  min_zoom?: number;
  max_zoom?: number;
  /** Deepest zoom the server has real tiles for; deeper zooms are upscaled. */
  max_native_zoom?: number;
  tile_size?: number;
  subdomains?: string;
  tms?: boolean;
  /** Chart overlays only: start switched off (still listed in the layer menu). */
  visible?: boolean;
}

export type LayerSpec = string | LayerConfig;

export interface EntityConfig {
  /**
   * Entity with latitude/longitude attributes (device_tracker, person, ...).
   * May contain `*` wildcards to include every matching entity, e.g. AIS targets.
   */
  entity?: string;
  /** Wildcard entries only: entity ids or patterns to leave out. */
  exclude?: string | string[];
  /** Separate position sensors. When set they are used for position and track history. */
  latitude_entity?: string;
  longitude_entity?: string;
  /** Display name. On a wildcard entry this names the group in the layer menu. */
  name?: string;
  color?: string;
  /** auto: vessel shape when a heading is known, otherwise a dot. */
  icon?: 'auto' | 'vessel' | 'dot';
  size?: number;
  label?: boolean;
  track?: boolean;
  track_color?: string;
  heading_entity?: string;
  heading_attribute?: string;
  course_entity?: string;
  speed_entity?: string;
  speed_attribute?: string;
  /** Unit of the speed attribute (kn, m/s, km/h, mph). Default kn. */
  speed_unit?: string;
  /** Extra state attributes to list in the info panel. */
  attributes?: string[];
}

/** S-52 display settings for `enc` chart layers. */
export interface ChartOptions {
  /** Colour palette. auto follows Home Assistant's dark mode. Default day. */
  scheme?: 'day' | 'dusk' | 'night' | 'auto';
  /** How much chart detail to draw. Default all. */
  detail?: 'base' | 'standard' | 'all';
  /** Safety depth/contour in metres; shallower water is shaded as unsafe. Default 10. */
  safety_depth?: number;
}

export interface MarineMapCardConfig {
  type: string;
  title?: string;
  chart_options?: ChartOptions;
  /** Tropical cyclone tracks and warning zones, when the BOM Marine integration is installed. Default true. */
  cyclones?: boolean;
  /** Tapping the chart shows the position (and marine park zone when that layer is on). Default true. */
  click_info?: boolean;
  entities?: (string | EntityConfig)[];
  /** Base map shown at start. */
  base_layer?: LayerSpec;
  /** Base maps offered in the layer menu. */
  base_layers?: LayerSpec[];
  /** Chart overlays drawn over the base map. */
  chart_layers?: LayerSpec[];
  /** Entity to keep centred, or true for the first entity. */
  follow?: string | boolean;
  /**
   * north: north at the top (default). heading: rotate the chart so the followed
   * vessel's heading is at the top. Can be switched with the compass button.
   */
  orientation?: 'north' | 'heading';
  /** Seconds after a manual pan before following resumes. 0 = stay paused. */
  follow_resume?: number;
  /** Hours of track history to load. 0 = only the track since the card opened. */
  hours_to_show?: number;
  default_zoom?: number;
  /** Fixed starting centre [lat, lon]; otherwise the followed entity or all entities. */
  center?: [number, number];
  /**
   * Map height: pixels, or any CSS length such as `60vh`. In a sections dashboard a pixel height becomes
   * whole grid rows and a CSS length keeps its size; a size set in the Layout tab wins. Ignored in panel views.
   */
  height?: number | string;
  /** Size in a sections dashboard, set by the Layout tab. */
  grid_options?: { columns?: number | 'full'; rows?: number | 'auto'; [key: string]: unknown };
  track_width?: number;
  /** Minimum movement in metres before a new track point is recorded. */
  track_min_distance?: number;
  max_track_points?: number;
  show_info?: boolean;
  show_scale?: boolean;
  show_layer_control?: boolean;
}
