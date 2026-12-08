import { globToRegExp, validHeading, validPosition } from './geo';
import type { EntityConfig, HassEntity } from './types';

type Entry = string | EntityConfig;

export interface FollowOption {
  value: string;
  label: string;
  /** False for a tracker that is not on the card yet: choosing it adds it. */
  listed: boolean;
}

/** The key the card gives an entry: its entity, or `latitude|longitude` for position sensors. None for wildcards. */
export function entryKey(entry: Entry): string | undefined {
  const cfg: EntityConfig = typeof entry === 'string' ? { entity: entry } : entry;
  if (cfg.entity) return cfg.entity.includes('*') ? undefined : cfg.entity;
  return cfg.latitude_entity && cfg.longitude_entity ? `${cfg.latitude_entity}|${cfg.longitude_entity}` : undefined;
}

function isAis(state: HassEntity): boolean {
  return state.attributes.mmsi !== undefined;
}

function hasPosition(state: HassEntity): boolean {
  return !!validPosition(state.attributes.latitude, state.attributes.longitude);
}

function isTracker(state: HassEntity): boolean {
  return state.entity_id.startsWith('device_tracker.') && hasPosition(state);
}

/** Anything the card can show by its own entity: device trackers and people with a position. */
function isTrackable(state: HassEntity): boolean {
  return (state.entity_id.startsWith('device_tracker.') || state.entity_id.startsWith('person.')) && hasPosition(state);
}

/** A tracker that reports a heading and is not an AIS target is most likely one of your own vessels. */
export function looksLikeVessel(state: HassEntity): boolean {
  return !isAis(state) && validHeading(state.attributes.true_heading ?? state.attributes.heading) !== undefined;
}

/** The tracker a new card starts with: a vessel if one can be told apart, else the first non-AIS tracker. */
export function stubEntity(states: Record<string, HassEntity>): string | undefined {
  const trackers = Object.values(states).filter(isTracker);
  return (trackers.find(looksLikeVessel) ?? trackers.find((s) => !isAis(s)) ?? trackers[0])?.entity_id;
}

/**
 * What the editor's Follow menu offers: the entries on the card, then every other device tracker and person
 * with a position, AIS targets last. Those a wildcard entry already shows are followed as they are; any other
 * is added to the card when chosen.
 */
export function followOptions(entries: Entry[], states: Record<string, HassEntity>): FollowOption[] {
  const out: FollowOption[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const key = entryKey(entry);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const cfg: EntityConfig = typeof entry === 'string' ? { entity: entry } : entry;
    const friendly = cfg.entity ? states[cfg.entity]?.attributes.friendly_name : undefined;
    out.push({ value: key, label: cfg.name || friendly || key, listed: true });
  }

  const wildcards = entries
    .map((e): EntityConfig => (typeof e === 'string' ? { entity: e } : e))
    .filter((c) => c.entity?.includes('*'))
    .map((c) => ({
      include: globToRegExp(c.entity!),
      exclude: ([] as string[]).concat(c.exclude ?? []).map(globToRegExp),
    }));
  const shownByWildcard = (id: string) => wildcards.some((w) => w.include.test(id) && !w.exclude.some((x) => x.test(id)));

  const others = Object.values(states)
    .filter((s) => isTrackable(s) && !seen.has(s.entity_id))
    .map((s) => ({
      id: s.entity_id,
      name: String(s.attributes.friendly_name || s.entity_id),
      ais: isAis(s),
      shown: shownByWildcard(s.entity_id),
    }))
    .sort((a, b) => Number(a.ais) - Number(b.ais) || a.name.localeCompare(b.name));
  for (const { id, name, shown } of others) {
    out.push({ value: id, label: shown ? name : `${name} (adds it to the card)`, listed: shown });
  }
  return out;
}

/** The configured follow target as a Follow menu value. `true` means the first vessel listed. */
export function followValue(follow: string | boolean | undefined, entries: Entry[]): string | undefined {
  if (follow === true) return entries.map(entryKey).find((k) => k);
  return follow || undefined;
}
