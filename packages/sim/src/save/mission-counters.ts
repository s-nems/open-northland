import { MissionState } from '../components/index.js';
import { isPlainRecord } from '../core/plain-value.js';
import type { ComponentSection, SaveGame, SaveGameSection } from './format.js';

/** The counters of the mission script `save` was taken on, by index; null when its script has not loaded. */
export function savedMissionCounters(save: SaveGame): readonly number[] | null {
  const [entry] = save.sections.find(isMissionState)?.entries ?? [];
  return entry === undefined ? null : countersOf(entry[1]);
}

/**
 * `save` with the first counters of its mission script at `values`, and nothing else of it changed. A
 * mission that another world hands values back to takes them here, before it is restored or stored:
 * written to the restored world instead, they would be missing from the save its replay starts at.
 * Unchanged when its script has not loaded or holds no counter at a value's index.
 */
export function withMissionCounters(save: SaveGame, values: readonly number[]): SaveGame {
  if (values.length === 0) return save;
  const sections = save.sections.map(
    (section): SaveGameSection =>
      isMissionState(section)
        ? {
            ...section,
            entries: section.entries.map(([entity, state]) => {
              const counters = countersOf(state).map((held, index) => values[index] ?? held);
              return [entity, { ...(state as object), counters }] as const;
            }),
          }
        : section,
  );
  return { ...save, sections };
}

function isMissionState(section: SaveGameSection): section is ComponentSection {
  return section.id === 'component' && section.name === MissionState.name;
}

function countersOf(state: unknown): readonly number[] {
  const counters = isPlainRecord(state) ? state.counters : undefined;
  if (!Array.isArray(counters) || !counters.every((value) => Number.isSafeInteger(value)))
    throw new Error(`component:${MissionState.name}: counters is no list of integers`);
  return counters;
}
