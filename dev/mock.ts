// Simulated Home Assistant for developing the card without a real instance.
import type { Connection, HassEntity, HomeAssistant, MarineMapCardConfig } from '../src/types';
import { sampleCyclones } from './cyclones';

const params = new URLSearchParams(location.search);

// Minimal stand-in for Home Assistant's <ha-card>.
class HaCard extends HTMLElement {
  private _header?: string;
  constructor() {
    super();
    this.attachShadow({ mode: 'open' }).innerHTML = `
      <style>
        :host { display:block; background:#fff; border-radius:12px; border:1px solid #d5dbe0; }
        h1 { margin:0; padding:12px 16px; font-size:20px; font-weight:400; }
      </style>
      <h1 hidden></h1><slot></slot>`;
  }
  set header(value: string | undefined) {
    this._header = value;
    const h1 = this.shadowRoot!.querySelector('h1')!;
    h1.hidden = !value;
    h1.textContent = value ?? '';
  }
  get header(): string | undefined {
    return this._header;
  }
}
customElements.define('ha-card', HaCard);

const RAD = Math.PI / 180;
function move(lat: number, lon: number, bearing: number, metres: number): [number, number] {
  const dLat = (metres * Math.cos(bearing * RAD)) / 111_320;
  const dLon = (metres * Math.sin(bearing * RAD)) / (111_320 * Math.cos(lat * RAD));
  return [lat + dLat, lon + dLon];
}

function entity(id: string, state: string, attributes: Record<string, unknown>): HassEntity {
  const now = new Date().toISOString();
  return { entity_id: id, state, attributes, last_changed: now, last_updated: now };
}

// Own vessel: leaves the marina and heads out among the islands.
const own = { lat: -20.205, lon: 148.83, heading: 55, speed: 18.4 };

// Earlier track: out of the marina and up the channel to where the simulation starts.
const HISTORY: [number, number][] = [
  [-20.2655, 148.7195],
  [-20.258, 148.728],
  [-20.248, 148.745],
  [-20.237, 148.765],
  [-20.226, 148.787],
  [-20.215, 148.808],
  [-20.205, 148.83],
];

const ais = [
  { mmsi: 999000001, name: 'SAMPLE FERRY', lat: -20.19, lon: 148.86, heading: 215, speed: 12.1, type: 'Passenger' },
  { mmsi: 999000002, name: 'SAMPLE CRUISER', lat: -20.15, lon: 148.88, heading: 40, speed: 9.8, type: 'Passenger' },
  { mmsi: 999000003, name: 'SAMPLE FREIGHTER', lat: -20.13, lon: 148.8, heading: 511, speed: 0.1, type: 'Cargo' },
  // A hostile name, to prove vessel names are never treated as HTML.
  { mmsi: 999000004, name: '<img src=x onerror="window.__xss=1">', lat: -20.22, lon: 148.86, heading: 300, speed: 6.5, type: 'Other' },
  { mmsi: 999000005, name: 'SAMPLE YACHT', lat: -20.24, lon: 148.79, heading: 10, speed: 5.2, type: 'Pleasure craft' },
];

const states: Record<string, HassEntity> = {};

function buildStates(): void {
  states['device_tracker.my_boat'] = entity('device_tracker.my_boat', 'not_home', {
    friendly_name: 'My Boat GPS',
    latitude: own.lat,
    longitude: own.lon,
    heading: own.heading,
    speed: own.speed,
  });
  states['sensor.my_boat_speed'] = entity('sensor.my_boat_speed', own.speed.toFixed(1), {
    unit_of_measurement: 'kn',
  });
  states['sensor.my_boat_course'] = entity('sensor.my_boat_course', own.heading.toFixed(1), {
    unit_of_measurement: '°',
  });
  for (const v of ais) {
    const id = `device_tracker.mmsi_${v.mmsi}_position`;
    states[id] = entity(id, 'not_home', {
      friendly_name: v.name,
      latitude: v.lat,
      longitude: v.lon,
      heading: v.heading,
      speed: v.speed,
      mmsi: v.mmsi,
      ship_type: v.type,
      nav_status: v.speed < 0.5 ? 'At anchor' : 'Under way using engine',
    });
  }
}

states['device_tracker.tender'] = entity('device_tracker.tender', 'not_home', {
  friendly_name: 'Tender',
  latitude: -20.155,
  longitude: 148.905,
});
states['sensor.tender_heading'] = entity('sensor.tender_heading', '216', { unit_of_measurement: '°' });
states['sensor.tender_speed'] = entity('sensor.tender_speed', '0.1', {
  unit_of_measurement: 'kn',
});
buildStates();

// ?cyclone=1 adds a made-up cyclone. ?cyclone=unchecked, =undrawn and =none show what the card says when BOM can't be
// asked, when a zone can't be read and when there is no cyclone.
const cyclone = params.get('cyclone');
const connection: Connection = {
  subscribeMessage: async (callback) => {
    const payload = sampleCyclones({
      complete: cyclone !== 'unchecked',
      drawn: cyclone !== 'undrawn',
      tracks: cyclone !== 'none',
    });
    setTimeout(() => callback(payload as never));
    return async () => undefined;
  },
  addEventListener: () => undefined,
  removeEventListener: () => undefined,
};

function makeHass(): HomeAssistant {
  return {
    states: { ...states },
    config: { latitude: -20.27, longitude: 148.72, components: cyclone ? ['bom_marine'] : [] },
    connection,
    themes: { darkMode: false },
    callWS: async <T>(msg: Record<string, unknown>): Promise<T> => {
      if (msg.type !== 'history/history_during_period') throw new Error(`unmocked ${String(msg.type)}`);
      const result: Record<string, unknown[]> = {};
      const start = Date.now() / 1000 - 3600;
      for (const id of msg.entity_ids as string[]) {
        if (id !== 'device_tracker.my_boat') continue;
        result[id] = HISTORY.map(([latitude, longitude], i) => ({
          s: 'not_home',
          a: { latitude, longitude },
          lu: start + i * 500,
        }));
      }
      return result as T;
    },
  };
}

const config: MarineMapCardConfig = {
  type: 'custom:marine-map-card',
  title: 'My Boat',
  follow: 'device_tracker.my_boat',
  orientation: params.has('heading') ? 'heading' : 'north',
  height: params.has('height') ? Number(params.get('height')) || params.get('height')! : 620,
  entities: [
    {
      entity: 'device_tracker.my_boat',
      name: 'My Boat',
      speed_entity: 'sensor.my_boat_speed',
      course_entity: 'sensor.my_boat_course',
    },
    {
      entity: 'device_tracker.tender',
      heading_entity: 'sensor.tender_heading',
      speed_entity: 'sensor.tender_speed',
    },
    { entity: 'device_tracker.mmsi_*', name: 'AIS targets' },
  ],
};

await (params.has('dist') ? import(/* @vite-ignore */ `${location.origin}/dist/marine-map-card.js`) : import('../src/marine-map-card'));

interface CardElement extends HTMLElement {
  hass?: HomeAssistant;
  setConfig(config: MarineMapCardConfig): void;
  layout?: string;
  getGridOptions(): { rows: number | 'auto' };
}
const card = document.createElement('marine-map-card') as CardElement;
card.setConfig(config);
card.hass = makeHass();
// ?rows=7 puts the card in a cell of a sections grid, built the way Home Assistant builds it: 56 px rows with
// 8 px gaps, the card inside an inline wrapper. ?rows=card uses the rows the card asks for; ?width= narrows it.
const rowsParam = params.get('rows');
if (rowsParam === null) {
  document.getElementById('host')!.append(card);
} else {
  card.layout = 'grid';
  const rows = rowsParam === 'card' ? card.getGridOptions().rows : rowsParam === 'auto' ? 'auto' : Number(rowsParam);
  const cell = document.createElement('div');
  cell.style.position = 'relative';
  if (typeof rows === 'number') cell.style.height = `${rows * 64 - 8}px`;
  if (params.has('width')) cell.style.width = `${params.get('width')}px`;
  const wrapper = document.createElement('span');
  wrapper.append(card);
  cell.append(wrapper);
  document.getElementById('host')!.append(cell);
}

// Advance the simulation: the vessel runs a slow turn so heading-up has something to follow.
const sim = { running: !params.has('paused'), step: 0 };
function tick(): void {
  sim.step++;
  own.heading = (55 + 25 * Math.sin(sim.step / 12) + 360) % 360;
  [own.lat, own.lon] = move(own.lat, own.lon, own.heading, 60);
  for (const v of ais) {
    if (v.speed > 0.5) [v.lat, v.lon] = move(v.lat, v.lon, v.heading, v.speed * 3);
  }
  buildStates();
  card.hass = makeHass();
}
setInterval(() => {
  if (sim.running) tick();
}, 1000);

Object.assign(window, { card, sim, tick, config });
