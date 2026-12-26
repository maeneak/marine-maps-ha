# Marine Map Card

A Home Assistant dashboard card that shows vessels and devices on marine charts.

- Official Australian Hydrographic Office charts (ENC and paper), with day / dusk / night colours
- Great Barrier Reef Marine Park zoning overlay; tap the chart to see the zone at that point
- Vessel markers that point along their heading, with name labels
- Follow a vessel, north-up or heading-up (the chart turns so the vessel's heading is at the top)
- Tracks, loaded from Home Assistant history and extended live
- AIS targets picked up automatically with a wildcard
- Tropical cyclone tracks and warning zones from the Bureau of Meteorology, with the
  [BOM Marine integration](#tropical-cyclones)
- Positions in degrees and decimal minutes, speeds in knots, range and bearing between vessels

The charts are **not for navigation**. They are drawn live from public AHO services and need an internet connection.

## Install

### With HACS

1. In HACS open **⋮ → Custom repositories**, add `https://github.com/maeneak/marine-maps-ha` and choose the type
   **Dashboard**.
2. Find **Marine Map Card** in HACS and download it. HACS registers the dashboard resource for you.
3. Refresh the browser, then add a card of type **Marine Map** to a dashboard.

Updates then appear in Home Assistant like any other HACS update.

### By hand

1. Copy `dist/marine-map-card.js` to the Home Assistant `config/www/` folder.
2. In Home Assistant go to **Settings → Dashboards → ⋮ → Resources → Add resource** and add
   `/local/marine-map-card.js` as a **JavaScript module**.
3. Add a card of type **Marine Map** to a dashboard.

After replacing the file with a newer build, change the resource URL to `/local/marine-map-card.js?v=2` (and so on) so
browsers load the new version.

## Example

```yaml
type: custom:marine-map-card
title: My Boat
follow: device_tracker.my_boat
orientation: north          # or heading
entities:
  - entity: device_tracker.my_boat
    name: My Boat
    heading_entity: sensor.my_boat_heading
    course_entity: sensor.my_boat_course_over_ground
    speed_entity: sensor.my_boat_speed_over_ground
  - entity: device_tracker.tender
    name: Tender
    heading_entity: sensor.tender_heading
    course_entity: sensor.tender_course_over_ground
    speed_entity: sensor.tender_speed_over_ground
  - entity: device_tracker.mmsi_*      # every AIS target
    name: AIS targets
```

## Using the card

| Control | What it does |
|---|---|
| **+ / −** | Zoom |
| **Compass** | Switch between north-up and heading-up. The needle always points north. |
| **Crosshair** | Follow the selected vessel (or the configured one). Dragging the chart stops following. |
| **Corners** | Zoom out to show all listed vessels |
| **Layers** | Choose the base map, switch charts on and off, show or hide tracks and AIS targets |
| Tap a vessel | Shows its position, speed, heading, range and bearing from your vessel, and AIS details |
| Tap the chart | Shows that position, its range and bearing from your vessel, and the marine park zone if zoning is on |

## Card options

| Option | Default | Description |
|---|---|---|
| `entities` | – | List of vessels and devices, see below |
| `title` | – | Card heading |
| `follow` | – | Vessel to keep centred: its entity, `latitude_entity\|longitude_entity` for one given by position sensors, or `true` for the first one. In the visual editor, choosing a tracker that is not on the card yet adds it. |
| `orientation` | `north` | `north` or `heading`. Heading-up uses the followed vessel's heading (the first vessel if nothing is followed). |
| `follow_resume` | `0` | Seconds after dragging the chart before following resumes. `0` leaves it off until the crosshair is tapped. |
| `hours_to_show` | `12` | Hours of track history to load. `0` shows only the track since the card opened. |
| `default_zoom` | `13` | Starting zoom, in standard web-map levels (2–19) |
| `center` | – | Fixed starting centre `[lat, lon]`, instead of the followed vessel |
| `height` | `420` | Map height: pixels, or a CSS size such as `60vh`. See [Size](#size). |
| `base_layer` | `ocean` | Base map at start: `ocean`, `satellite`, `osm`, `dark`, `gebco`, or a custom layer |
| `base_layers` | the first four | Base maps offered in the layer menu |
| `chart_layers` | see below | Chart overlays, drawn in the order listed |
| `chart_options` | – | Display settings for ENC charts, see below |
| `cyclones` | `true` | Tropical cyclone tracks and warning zones, see [Tropical cyclones](#tropical-cyclones) |
| `click_info` | `true` | Tapping the chart shows position and zone |
| `show_info` | `true` | Info panel for the selected vessel |
| `show_scale` | `true` | Scale bar in nautical miles |
| `show_layer_control` | `true` | Layers button |
| `track_width` | `3` | Track line width in pixels |
| `track_min_distance` | `5` | Metres a vessel must move before a new track point is recorded |
| `max_track_points` | `5000` | Longest track kept per vessel; older parts are thinned beyond this |

### Size

- **Sections dashboards.** The card spans the full width of its section. A height in pixels becomes whole grid rows
  (56 px each, with 8 px gaps), so the card lines up with its neighbours and the **Layout** tab shows its size. A CSS
  height such as `60vh` or `calc(100vh - 240px)` keeps that size as the window changes. Resizing the card in the
  Layout tab overrides `height`, and changing the height in the visual editor clears that override.
- **Masonry and sidebar views.** The map is `height` tall, 420 px by default.
- **Panel views.** The map fills the view and `height` is ignored.

The buttons, info panel and layer menu adapt to the size of the card, so it also works in a narrow column or a short
cell.

### Entities

Each entry is an entity id, or an object:

| Option | Description |
|---|---|
| `entity` | An entity with latitude and longitude (device tracker, person). A `*` wildcard includes every matching entity. |
| `exclude` | With a wildcard: entity ids or patterns to leave out, e.g. your own vessel's AIS entry |
| `latitude_entity`, `longitude_entity` | Separate position sensors, used instead of the entity's own position. Their history is much lighter to load, which suits long tracks. |
| `name` | Name shown on the map label and in the info panel, instead of the entity's friendly name. On a wildcard entry it names the group in the layer menu. |
| `color` | Marker and track colour |
| `icon` | `auto` (vessel shape when a heading is known, otherwise a dot), `vessel` or `dot` |
| `size` | Marker size in pixels |
| `label` | Show the name next to the marker. Default on, off for wildcard entries. |
| `track` | Show a track. Default on, **off for wildcard entries**. |
| `track_color` | Track colour, if different from the marker |
| `heading_entity` / `heading_attribute` | Where the heading comes from. Without these, the `true_heading` or `heading` attribute is used. |
| `course_entity` | Course over ground sensor. Without it, a `course` attribute or the direction of travel is used. |
| `speed_entity` / `speed_attribute` | Where the speed comes from. Without these, the `speed` attribute is used. |
| `speed_unit` | Unit of a speed attribute: `kn` (default), `m/s`, `km/h` or `mph`. Phone trackers report `m/s`. |
| `attributes` | State attributes to list in the info panel, replacing the AIS defaults |

A marker points along its heading. If there is no heading it uses course over ground, but only above half a knot, so a
vessel at anchor does not spin.

### Charts

Built-in chart overlays:

| Name | Chart |
|---|---|
| `aho_enc` | AHO electronic charts (S-52) |
| `aho_paper` | AHO paper charts |
| `aho_simple` | AHO simplified electronic charts |
| `gbr_zoning` | Great Barrier Reef Marine Park zoning (GBRMPA, via eAtlas) |
| `openseamap` | OpenSeaMap seamarks |
| `noaa_enc` | NOAA electronic charts (US waters) |

By default the layer menu offers `aho_enc` (on), `aho_paper`, `gbr_zoning` and `openseamap` (off). To change that:

```yaml
chart_layers:
  - aho_enc
  - preset: gbr_zoning
    opacity: 0.5
  - preset: openseamap
    visible: false            # in the menu, switched off at start
  - name: Our own charts      # custom tile server
    url: https://charts.example.com/{z}/{x}/{y}.png
    max_native_zoom: 16
```

Custom layer options: `name`, `url`, `type` (`xyz` tiles by default, `wms`, `arcgis` for an ArcGIS export endpoint, or
`enc` for an Esri Maritime Chart Service), `layers` (WMS), `opacity`, `attribution`, `min_zoom`, `max_zoom`,
`max_native_zoom`, `tile_size`, `subdomains`, `tms`, `visible`, `info_properties` (WMS properties shown on tap).
Layer URLs must be `https` when Home Assistant is.

ENC display settings apply to `aho_enc` and `noaa_enc`:

```yaml
chart_options:
  scheme: auto        # day, dusk, night, or auto to follow Home Assistant's dark mode
  detail: all         # base, standard or all
  safety_depth: 10    # metres; shallower water is shaded as unsafe
```

## Tropical cyclones

> **Not for emergencies.** This does not replace the Bureau of Meteorology's warnings. In a cyclone follow
> [BOM](https://www.bom.gov.au/) and your state's emergency services.

With the BOM Marine integration (`bom_marine`) installed, and a location there in Queensland, New South Wales, the
Northern Territory or Western Australia, the map shows the tropical systems that have a forecast track map. Only the
states that have a location are checked: a cyclone off another state isn't shown.

- **The track.** A badge at each position BOM gives, with the day and time: `L` for a tropical low, or the category, 1
  to 5. The largest is where BOM last found it, and the rest are forecast. A dashed circle around each shows how far out
  the position may be.
- **Zones** in BOM's colours: dark orange for a warning, light orange for a watch, and grey for the likely track. BOM
  draws warning and watch zones over land and islands only, so the sea beside a warning zone is not shaded. That does
  not mean it is clear.
- **A line at the top** for each system, wherever the map is, with its issue time and when the next is due. Tap it to go
  there. Tap a badge for the details and a link to BOM's track map.

- **Not every position.** BOM's own map can show positions that its data leaves out, such as a category 2 where the
  system crosses the coast. Between two badges, expect the stronger of the two, and check BOM's map.

New issues appear by themselves. A track is taken off the map when it expires. If BOM can't be reached, or part of a
warning can't be read, the line at the top says so. An empty map alone doesn't mean there is no cyclone: when BOM has been
asked and has none for those states, the layer menu reads *Tropical cyclones (none now)*.

Untick *Tropical cyclones* in the layer menu to hide them, or set `cyclones: false` to leave them out.

## Notes

- **Track history size.** History for a device tracker includes all its attributes on every update, so a long history
  for a fast-updating tracker is a large download. If tracks are slow to appear, lower `hours_to_show`, or give the
  vessel `latitude_entity` and `longitude_entity` sensors. This is also why AIS tracks are off by default.
- **AIS speed.** A `speed` attribute is assumed to be in knots unless `speed_unit` says otherwise.
- **Rotation.** The chart only turns in heading-up mode; it cannot be rotated by hand.
- **WebGL.** The map needs a browser with WebGL, which covers current phones, tablets and desktops.

## Development

```
npm run dev        # test page at http://localhost:5173/dev/index.html with simulated vessels
npm test           # unit tests
npm run build      # typecheck and build dist/marine-map-card.js
```

The test page takes `?heading=1` (start heading-up), `?paused=1` (vessels stay still), `?dist=1` (load the built file
instead of the source) and `?cyclone=1` (a made-up cyclone; `unchecked`, `undrawn` and `none` show the other cases).

| File | Purpose |
|---|---|
| `src/marine-map-card.ts` | The card: map, vessels, follow, rotation, tracks, info panel |
| `src/layers.ts` | Built-in base maps and charts, and the requests sent to chart servers |
| `src/map-layers.ts` | Drawing tiled layers and whole-view chart images on the map |
| `src/cyclones.ts` | Reading and wording the cyclone data, and what is drawn of it |
| `src/cyclone-feed.ts` | The subscription to the BOM Marine integration |
| `src/cyclone-layer.ts` | Drawing cyclones on the map |
| `src/history.ts` | Turning Home Assistant history into tracks |
| `src/geo.ts` | Distances, bearings, formatting |
| `src/editor.ts` | The visual editor |

The map is drawn with MapLibre GL, bundled into the card along with its worker so there is one file to deploy.
