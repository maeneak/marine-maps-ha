import { css } from 'lit';

export const cardStyles = css`
  /* In a sections grid the card's wrappers are inline, so 100% here is the height of the grid cell. */
  :host {
    display: block;
    height: 100%;
  }
  ha-card {
    height: 100%;
    display: flex;
    flex-direction: column;
    overflow: hidden;
  }
  .wrap {
    position: relative;
    flex: none;
    height: var(--mm-height, 420px);
    min-height: 200px;
    /* Lets the controls and panels below adapt to the size of the map, not of the window. */
    container-type: size;
    /* Keep the map's stacking order from covering Home Assistant menus and dialogs. */
    isolation: isolate;
    --mm-surface: var(--card-background-color, #fff);
    --mm-ink: var(--primary-text-color, #1d2b36);
    --mm-mute: var(--secondary-text-color, #5c6b76);
    --mm-accent: var(--primary-color, #03a9f4);
  }
  /* A grid cell or panel sets the size: the map takes whatever the title leaves. */
  .wrap.fill {
    flex: 1 1 auto;
    height: auto;
    min-height: 0;
  }
  :host([layout='panel']) .wrap {
    min-height: 320px;
  }
  #map {
    position: absolute;
    inset: 0;
    z-index: 0;
    background: #cfe3ee;
    font: inherit;
  }
  .maplibregl-ctrl-bottom-left {
    bottom: var(--mm-bottom, 0px);
    transition: bottom 0.15s ease;
  }
  .maplibregl-ctrl-scale {
    background: rgba(255, 255, 255, 0.7);
    border-color: #1d2b36;
    color: #1d2b36;
    font-size: 11px;
    font-weight: 600;
  }

  /* Vessel markers */
  .mm-marker {
    border-radius: 50%;
    cursor: pointer;
  }
  .mm-marker.selected {
    box-shadow:
      0 0 0 2px rgba(255, 255, 255, 0.95),
      0 0 0 4px var(--mm-color);
  }
  .mm-rot,
  .mm-rot svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .mm-rot {
    filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.55));
  }
  .mm-label {
    position: absolute;
    left: calc(100% + 4px);
    top: 50%;
    transform: translateY(-50%);
    padding: 1px 6px;
    border-radius: 4px;
    background: rgba(255, 255, 255, 0.88);
    color: #14242f;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.3);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.4;
    white-space: nowrap;
    pointer-events: none;
  }

  /* Tap-on-chart popup */
  .maplibregl-popup-content {
    padding: 10px 14px;
    border-radius: 10px;
    color: #1d2b36;
    font-size: 13px;
    line-height: 1.4;
  }
  .maplibregl-popup-close-button {
    width: 28px;
    height: 28px;
    font-size: 18px;
    color: #5c6b76;
  }
  .mm-pop-pos {
    padding-right: 20px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .mm-pop-feature {
    margin-top: 6px;
    padding-top: 6px;
    border-top: 1px solid #ddd;
  }
  .mm-pop-feature div:first-child {
    font-weight: 600;
  }
  .mm-pop-note {
    margin-top: 4px;
    color: #5c6b76;
  }

  .mm-pop-key::before {
    content: '';
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 6px;
    border-radius: 2px;
    background: var(--mm-color);
  }
  /* Cyclone positions: a filled badge with the category, or a hollow one for a low */
  .mm-cyclone {
    cursor: pointer;
  }
  .mm-cyclone-dot {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    box-sizing: border-box;
    border: 2px solid #fff;
    border-radius: 50%;
    background: #b3261e;
    color: #fff;
    box-shadow: 0 0 0 1px #1d2b36;
    font-size: 12px;
    font-weight: 700;
    line-height: 1;
  }
  .mm-cyclone.low .mm-cyclone-dot {
    background: #1d2b36;
  }
  .mm-cyclone.latest .mm-cyclone-dot {
    width: 28px;
    height: 28px;
    font-size: 14px;
  }
  .mm-cyclone.crowded,
  .mm-cyclone.unlabelled .mm-label {
    display: none;
  }

  /* One line for each cyclone, between the buttons at the top */
  .cyclones {
    position: absolute;
    z-index: 2;
    top: 10px;
    left: 56px;
    right: 56px;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    pointer-events: none;
  }
  .cyclone,
  .cyclone-note {
    max-width: 100%;
    box-sizing: border-box;
    padding: 5px 12px;
    border: 0;
    border-left: 4px solid #d9480f;
    border-radius: 8px;
    background: var(--mm-surface);
    color: var(--mm-ink);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.35);
    font: inherit;
    font-size: 12px;
    line-height: 1.35;
    text-align: left;
  }
  .cyclone {
    display: flex;
    flex-wrap: wrap;
    column-gap: 10px;
    cursor: pointer;
    pointer-events: auto;
  }
  .cyclone .warn {
    font-weight: 600;
  }
  .cyclone-note {
    border-left-color: var(--mm-mute);
  }
  /* Leaves some of the map to see, however small the card is. */
  .info.cyclone-panel {
    max-height: 50%;
  }
  .cyclone-info .info-grid {
    flex-wrap: wrap;
    overflow: visible;
  }
  .cyclone-info {
    min-height: 0;
    overflow-y: auto;
  }
  .cyclone-info p {
    margin: 8px 0;
    line-height: 1.4;
  }
  .cyclone-info .mute {
    color: var(--mm-mute);
  }
  .cyclone-info .key {
    display: inline-block;
    width: 10px;
    height: 10px;
    margin-right: 6px;
    border-radius: 2px;
  }
  .cyclone-info a {
    color: var(--mm-accent);
  }
  .cyclones ~ .loading {
    top: auto;
    bottom: 36px;
  }

  /* Buttons over the map */
  .tools {
    position: absolute;
    z-index: 2;
    top: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }
  .tools.left {
    left: 10px;
  }
  .tools.right {
    right: 10px;
  }
  .group {
    display: flex;
    flex-direction: column;
    border-radius: 8px;
    overflow: hidden;
    background: var(--mm-surface);
    box-shadow: 0 1px 5px rgba(0, 0, 0, 0.4);
  }
  button {
    font: inherit;
    cursor: pointer;
  }
  .group button {
    width: 36px;
    height: 36px;
    padding: 8px;
    border: none;
    border-bottom: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
    background: none;
    color: var(--mm-ink);
  }
  .group button:last-child {
    border-bottom: none;
  }
  .group button:hover {
    background: var(--secondary-background-color, rgba(0, 0, 0, 0.06));
  }
  .group button.active,
  .info-head button.active {
    background: var(--mm-accent);
    color: #fff;
  }
  button svg {
    display: block;
    width: 100%;
    height: 100%;
  }
  .needle {
    display: block;
    width: 100%;
    height: 100%;
    transition: transform 0.2s linear;
  }

  /* Layer menu */
  .layers {
    position: absolute;
    z-index: 3;
    top: 10px;
    right: 54px;
    max-width: calc(100% - 120px);
    max-height: calc(100% - 20px);
    box-sizing: border-box;
    overflow-y: auto;
    padding: 4px 14px 10px;
    border-radius: 10px;
    background: var(--mm-surface);
    color: var(--mm-ink);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    font-size: 13px;
  }
  .layers h3 {
    margin: 10px 0 4px;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    color: var(--mm-mute);
  }
  .layers label {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 30px;
    cursor: pointer;
  }
  .layers input {
    width: 16px;
    height: 16px;
    margin: 0;
    accent-color: var(--mm-accent);
  }

  .attrib {
    position: absolute;
    z-index: 1;
    right: 0;
    bottom: var(--mm-bottom, 0px);
    max-width: 60%;
    padding: 1px 6px;
    border-top-left-radius: 4px;
    background: rgba(255, 255, 255, 0.7);
    color: #333;
    font-size: 10px;
    line-height: 1.5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: bottom 0.15s ease;
  }
  .attrib:empty {
    display: none;
  }
  .attrib:hover {
    white-space: normal;
  }

  .loading,
  .error {
    position: absolute;
    z-index: 2;
    top: 10px;
    left: 50%;
    transform: translateX(-50%);
    padding: 3px 10px;
    border-radius: 12px;
    background: var(--mm-surface);
    color: var(--mm-mute);
    box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3);
    font-size: 12px;
    pointer-events: none;
  }
  .loading {
    /* Only appears when a chart takes noticeably long, so quick loads do not flicker. */
    animation: mm-appear 0.2s 0.7s both;
  }
  .error {
    top: 50%;
    max-width: 80%;
    color: var(--error-color, #b00020);
    text-align: center;
  }
  @keyframes mm-appear {
    from {
      opacity: 0;
    }
    to {
      opacity: 1;
    }
  }

  /* Info panel */
  .info {
    position: absolute;
    z-index: 2;
    left: 8px;
    bottom: 8px;
    width: calc(100% - 16px);
    max-width: 440px;
    max-height: calc(100% - 16px);
    box-sizing: border-box;
    display: flex;
    flex-direction: column;
    padding: 8px 10px 10px 12px;
    border-radius: var(--ha-card-border-radius, var(--ha-border-radius-lg, 12px));
    background: var(--mm-surface);
    color: var(--mm-ink);
    box-shadow: 0 2px 10px rgba(0, 0, 0, 0.35);
    font-size: 13px;
  }
  .info-head {
    display: flex;
    align-items: center;
    gap: 6px;
  }
  .swatch {
    flex: none;
    width: 12px;
    height: 12px;
    border-radius: 50%;
    border: 2px solid #fff;
    box-shadow: 0 0 0 1px rgba(0, 0, 0, 0.3);
  }
  .info-name {
    flex: 1;
    min-width: 0;
    font-size: 15px;
    font-weight: 600;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .info-head button {
    flex: none;
    width: 34px;
    height: 34px;
    padding: 7px;
    border: none;
    border-radius: 50%;
    background: none;
    color: var(--mm-mute);
  }
  .info-head button:hover:not(.active) {
    background: var(--secondary-background-color, rgba(0, 0, 0, 0.08));
  }
  .info-grid {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 18px;
    min-height: 0;
    margin-top: 4px;
    overflow-y: auto;
  }
  .field {
    min-width: 0;
  }
  .field .k {
    display: block;
    font-size: 10px;
    font-weight: 600;
    letter-spacing: 0.5px;
    text-transform: uppercase;
    color: var(--mm-mute);
  }
  .field .v {
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
  }

  .mm-marker:focus-visible {
    outline: 2px solid var(--mm-accent);
    outline-offset: 3px;
  }

  /* Small maps: a narrow column, or a short grid cell. */
  @container (max-width: 420px) {
    .layers {
      left: 10px;
      max-width: none;
    }
    .info-grid {
      gap: 4px 14px;
    }
  }
  @container (max-height: 360px) {
    /* Below the buttons, which are in a row here, and gone while the panel says the same. */
    .cyclones {
      top: 54px;
      left: 10px;
      right: 10px;
    }
    .wrap:has(.cyclone-panel) .cyclone {
      display: none;
    }
    /* Buttons in rows, and the readings on one line that scrolls sideways, so the map stays visible. */
    .tools.left,
    .group {
      flex-direction: row;
      align-items: flex-start;
    }
    .group button {
      border-bottom: none;
      border-right: 1px solid var(--divider-color, rgba(0, 0, 0, 0.12));
    }
    .group button:last-child {
      border-right: none;
    }
    .info {
      padding: 4px 8px 6px 10px;
    }
    .info-head button {
      width: 30px;
      height: 30px;
      padding: 6px;
    }
    .info-grid {
      flex-wrap: nowrap;
      margin-top: 0;
      overflow-x: auto;
      scrollbar-width: thin;
      overflow-y: hidden;
    }
    .field {
      flex: none;
    }
  }
`;
